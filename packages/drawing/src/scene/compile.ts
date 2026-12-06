import { cubicConnectorPoints } from "../geometry/curves";
import { estimateTextWidth } from "../geometry/text-metrics";
import { isPositioned, type PositionedCanvasElement } from "./positioned";
import {
	type CanvasAlignLayout,
	type CanvasDistributeLayout,
	type CanvasElement,
	type CanvasElementBounds,
	type CanvasFlowLayout,
	type CanvasFrameElement,
	type CanvasGridLayout,
	type CanvasLayout,
	type CanvasPoint,
	type CanvasShapeElement,
	type CanvasSpec,
} from "./schema";
import {
	type CanvasSide,
	canvasComposedOnOutline,
	canvasComposedOutlinePoint,
	isCanvasComposedShape,
} from "./shapes";

function elementBounds(element: PositionedCanvasElement): CanvasElementBounds {
	if (element.type === "text") {
		const lines = element.text.split("\n");
		return {
			x: element.x,
			y: element.y,
			width: element.maxWidth ?? estimateTextWidth(element.text, element.fontSize),
			height: lines.length * element.fontSize * (element.lineHeight ?? 1.35),
		};
	}
	return {
		x: element.x,
		y: element.y,
		width: element.width,
		height: element.height,
	};
}

function repositionElement(element: CanvasElement, x: number, y: number): CanvasElement {
	if (!isPositioned(element)) return element;
	return { ...element, x, y };
}

function layoutTargets(
	elements: readonly CanvasElement[],
	ids: readonly string[],
): PositionedCanvasElement[] {
	const byId = new Map(elements.map((element) => [element.id, element]));
	return ids.flatMap((id) => {
		const element = byId.get(id);
		return element && isPositioned(element) ? [element] : [];
	});
}

function replacePositions(
	elements: readonly CanvasElement[],
	positions: ReadonlyMap<string, CanvasPoint>,
): CanvasElement[] {
	return elements.map((element) => {
		const position = positions.get(element.id);
		return position ? repositionElement(element, position.x, position.y) : element;
	});
}

function compileFlowLayout(
	elements: readonly CanvasElement[],
	layout: CanvasFlowLayout,
): CanvasElement[] {
	const targets = layoutTargets(elements, layout.ids);
	const firstTarget = targets[0];
	if (!firstTarget) return [...elements];
	const firstBounds = elementBounds(firstTarget);
	const originX = layout.x ?? firstBounds.x;
	const originY = layout.y ?? firstBounds.y;
	const gap = layout.type === "stack" ? (layout.gap ?? 0) : (layout.gap ?? 32);
	const positions = new Map<string, CanvasPoint>();
	let cursor = layout.type === "column" ? originY : originX;
	for (const target of targets) {
		const bounds = elementBounds(target);
		positions.set(target.id, {
			x: layout.type === "column" || layout.type === "stack" ? originX : cursor,
			y: layout.type === "column" ? cursor : originY,
		});
		if (layout.type !== "stack") {
			cursor += (layout.type === "column" ? bounds.height : bounds.width) + gap;
		}
	}
	return replacePositions(elements, positions);
}

function compileGridLayout(
	elements: readonly CanvasElement[],
	layout: CanvasGridLayout,
): CanvasElement[] {
	const targets = layoutTargets(elements, layout.ids);
	if (targets.length === 0) return [...elements];
	const columns = Math.max(1, Math.floor(layout.columns));
	const bounds = targets.map(elementBounds);
	const columnWidths = Array.from({ length: columns }, (_, column) =>
		Math.max(
			0,
			...bounds.filter((_, index) => index % columns === column).map((entry) => entry.width),
		),
	);
	const rows = Math.ceil(targets.length / columns);
	const rowHeights = Array.from({ length: rows }, (_, row) =>
		Math.max(
			0,
			...bounds
				.filter((_, index) => Math.floor(index / columns) === row)
				.map((entry) => entry.height),
		),
	);
	const firstBounds = bounds[0];
	if (!firstBounds) return [...elements];
	const originX = layout.x ?? firstBounds.x;
	const originY = layout.y ?? firstBounds.y;
	const columnGap = layout.columnGap ?? 32;
	const rowGap = layout.rowGap ?? 32;
	const positions = new Map<string, CanvasPoint>();
	targets.forEach((target, index) => {
		const column = index % columns;
		const row = Math.floor(index / columns);
		positions.set(target.id, {
			x:
				originX +
				columnWidths.slice(0, column).reduce((sum, width) => sum + width, 0) +
				columnGap * column,
			y: originY + rowHeights.slice(0, row).reduce((sum, height) => sum + height, 0) + rowGap * row,
		});
	});
	return replacePositions(elements, positions);
}

function axisStart(bounds: CanvasElementBounds, axis: "x" | "y"): number {
	return axis === "x" ? bounds.x : bounds.y;
}

function axisSize(bounds: CanvasElementBounds, axis: "x" | "y"): number {
	return axis === "x" ? bounds.width : bounds.height;
}

function compileAlignLayout(
	elements: readonly CanvasElement[],
	layout: CanvasAlignLayout,
): CanvasElement[] {
	const targets = layoutTargets(elements, layout.ids);
	if (targets.length === 0) return [...elements];
	const bounds = targets.map(elementBounds);
	const starts = bounds.map((entry) => axisStart(entry, layout.axis));
	const ends = bounds.map((entry) => axisStart(entry, layout.axis) + axisSize(entry, layout.axis));
	const centers = bounds.map(
		(entry) => axisStart(entry, layout.axis) + axisSize(entry, layout.axis) / 2,
	);
	const anchor =
		layout.alignment === "start"
			? Math.min(...starts)
			: layout.alignment === "end"
				? Math.max(...ends)
				: centers.reduce((sum, center) => sum + center, 0) / centers.length;
	const positions = new Map<string, CanvasPoint>();
	targets.forEach((target, index) => {
		const boundsEntry = bounds[index];
		if (!boundsEntry) return;
		const start =
			layout.alignment === "start"
				? anchor
				: layout.alignment === "end"
					? anchor - axisSize(boundsEntry, layout.axis)
					: anchor - axisSize(boundsEntry, layout.axis) / 2;
		positions.set(target.id, {
			x: layout.axis === "x" ? start : boundsEntry.x,
			y: layout.axis === "y" ? start : boundsEntry.y,
		});
	});
	return replacePositions(elements, positions);
}

function compileDistributeLayout(
	elements: readonly CanvasElement[],
	layout: CanvasDistributeLayout,
): CanvasElement[] {
	const targets = layoutTargets(elements, layout.ids).sort(
		(left, right) =>
			axisStart(elementBounds(left), layout.axis) - axisStart(elementBounds(right), layout.axis),
	);
	if (targets.length < 2) return [...elements];
	const bounds = targets.map(elementBounds);
	const first = bounds[0];
	const last = bounds[bounds.length - 1];
	if (!first || !last) return [...elements];
	const firstStart = axisStart(first, layout.axis);
	const lastEnd = axisStart(last, layout.axis) + axisSize(last, layout.axis);
	const totalSize = bounds.reduce((sum, entry) => sum + axisSize(entry, layout.axis), 0);
	const gap = layout.gap ?? Math.max(0, (lastEnd - firstStart - totalSize) / (targets.length - 1));
	const positions = new Map<string, CanvasPoint>();
	let cursor = firstStart;
	targets.forEach((target, index) => {
		const boundsEntry = bounds[index];
		if (!boundsEntry) return;
		positions.set(target.id, {
			x: layout.axis === "x" ? cursor : boundsEntry.x,
			y: layout.axis === "y" ? cursor : boundsEntry.y,
		});
		cursor += axisSize(boundsEntry, layout.axis) + gap;
	});
	return replacePositions(elements, positions);
}

function compileLayout(elements: readonly CanvasElement[], layout: CanvasLayout): CanvasElement[] {
	switch (layout.type) {
		case "row":
		case "column":
		case "stack":
			return compileFlowLayout(elements, layout);
		case "grid":
			return compileGridLayout(elements, layout);
		case "align":
			return compileAlignLayout(elements, layout);
		case "distribute":
			return compileDistributeLayout(elements, layout);
	}
}

type BoundableCanvasElement = CanvasShapeElement | CanvasFrameElement;

function elementCenter(element: CanvasElementBounds): CanvasPoint {
	return {
		x: element.x + element.width / 2,
		y: element.y + element.height / 2,
	};
}

function boundEndpointToward(
	source: CanvasElementBounds | BoundableCanvasElement,
	targetCenter: CanvasPoint,
): CanvasPoint {
	const sourceCenter = elementCenter(source);
	const dx = targetCenter.x - sourceCenter.x;
	const dy = targetCenter.y - sourceCenter.y;
	const [side, point]: readonly [CanvasSide, CanvasPoint] =
		Math.abs(dx) >= Math.abs(dy)
			? [
					dx >= 0 ? "right" : "left",
					{ x: dx >= 0 ? source.x + source.width : source.x, y: sourceCenter.y },
				]
			: [
					dy >= 0 ? "bottom" : "top",
					{ x: sourceCenter.x, y: dy >= 0 ? source.y + source.height : source.y },
				];
	// A composed shape's side is a curve or a taper drawn in from its box.
	return "type" in source && source.type === "node" && isCanvasComposedShape(source.shape)
		? canvasComposedOutlinePoint({ ...source, shape: source.shape }, side, point)
		: point;
}

/** How far a connector's end may sit off its element's outline and still be bound to it. */
const OUTLINE_TOLERANCE = 0.5;

/** A point on an element's drawn outline: its ellipse, its diamond, or the box of any other shape. */
function onOutline(point: CanvasPoint, element: BoundableCanvasElement): boolean {
	const a = element.width / 2;
	const b = element.height / 2;
	const dx = (point.x - element.x - a) / a;
	const dy = (point.y - element.y - b) / b;
	const shape = element.type === "node" ? element.shape : "rectangle";
	if (element.type === "node" && isCanvasComposedShape(element.shape))
		return canvasComposedOnOutline(
			{ ...element, shape: element.shape },
			point,
			OUTLINE_TOLERANCE + 0.5,
		);
	const off = OUTLINE_TOLERANCE / Math.min(a, b);
	if (shape === "ellipse" || shape === "circle") return Math.abs(Math.hypot(dx, dy) - 1) <= off;
	if (shape === "diamond") return Math.abs(Math.abs(dx) + Math.abs(dy) - 1) <= off;
	const within = (value: number, low: number, high: number) =>
		value >= low - OUTLINE_TOLERANCE && value <= high + OUTLINE_TOLERANCE;
	const near = (value: number, edge: number) => Math.abs(value - edge) <= OUTLINE_TOLERANCE;
	return (
		(within(point.y, element.y, element.y + element.height) &&
			(near(point.x, element.x) || near(point.x, element.x + element.width))) ||
		(within(point.x, element.x, element.x + element.width) &&
			(near(point.y, element.y) || near(point.y, element.y + element.height)))
	);
}

/**
 * A curve from one element to another, as a curved connector carries it: from
 * the middle of the side each faces the other by, leaving and arriving square
 * to that side, so it never runs back through either.
 */
export function curvedConnectorBetween(
	source: CanvasElementBounds,
	target: CanvasElementBounds,
): [CanvasPoint, ...CanvasPoint[]] {
	const start = boundEndpointToward(source, elementCenter(target));
	const end = boundEndpointToward(target, elementCenter(source));
	const sourceCenter = elementCenter(source);
	const targetCenter = elementCenter(target);
	const horizontal =
		Math.abs(targetCenter.x - sourceCenter.x) >= Math.abs(targetCenter.y - sourceCenter.y);
	const axis = horizontal ? "x" : "y";
	const reach = (end[axis] - start[axis]) / 2;
	const along = (point: CanvasPoint, distance: number): CanvasPoint =>
		horizontal ? { x: point.x + distance, y: point.y } : { x: point.x, y: point.y + distance };
	return cubicConnectorPoints([start, along(start, reach), along(end, -reach), end]);
}

/** What a connector can start or end at, by node id: nodes and frames that carry one. */
export function connectorEndpoints(
	elements: readonly CanvasElement[],
): Map<string, CanvasShapeElement | CanvasFrameElement> {
	return new Map(
		elements.flatMap((element): (readonly [string, CanvasShapeElement | CanvasFrameElement])[] =>
			element.type === "node"
				? [[element.nodeId, element]]
				: element.type === "frame" && element.nodeId !== undefined
					? [[element.nodeId, element]]
					: [],
		),
	);
}

function synchronizeBindings(elements: readonly CanvasElement[]): CanvasElement[] {
	const shapesByNodeId = connectorEndpoints(elements);
	const boundableElementsById = new Map<string, BoundableCanvasElement>();
	for (const element of elements) {
		if (element.type === "node" || element.type === "frame") {
			boundableElementsById.set(element.id, element);
		}
	}
	const synchronizedConnectors = elements.map((element): CanvasElement => {
		if (element.type === "arrow") {
			const source = shapesByNodeId.get(element.sourceNodeId);
			const target = shapesByNodeId.get(element.targetNodeId);
			if (!source || !target) return element;
			// A curve still bound at both ends keeps its shape; one whose ends moved is redrawn.
			if (element.curved) {
				const start = element.points[0];
				const end = element.points[element.points.length - 1] ?? start;
				return onOutline(start, source) && onOutline(end, target)
					? element
					: { ...element, points: curvedConnectorBetween(source, target) };
			}
			return {
				...element,
				points: [
					boundEndpointToward(source, elementCenter(target)),
					...element.points.slice(1, -1),
					boundEndpointToward(target, elementCenter(source)),
				] as [CanvasPoint, ...CanvasPoint[]],
			};
		}
		if (element.type === "line") {
			const startTarget = element.startBinding
				? boundableElementsById.get(element.startBinding.elementId)
				: undefined;
			const endTarget = element.endBinding
				? boundableElementsById.get(element.endBinding.elementId)
				: undefined;
			if (!startTarget && !endTarget) return element;
			const points: [CanvasPoint, CanvasPoint, ...CanvasPoint[]] = [
				element.points[0],
				element.points[1],
				...element.points.slice(2),
			];
			if (startTarget) {
				points[0] = boundEndpointToward(
					startTarget,
					endTarget ? elementCenter(endTarget) : (points[points.length - 1] ?? points[0]),
				);
			}
			if (endTarget) {
				points[points.length - 1] = boundEndpointToward(
					endTarget,
					startTarget ? elementCenter(startTarget) : points[0],
				);
			}
			return { ...element, points };
		}
		return element;
	});
	const elementsById = new Map(synchronizedConnectors.map((element) => [element.id, element]));
	return synchronizedConnectors.map((element) => {
		if (element.type !== "text" || !element.containerId) return element;
		const container = elementsById.get(element.containerId);
		if (container?.type === "node") {
			const center = elementCenter(container);
			return { ...element, x: center.x, y: center.y };
		}
		if (container?.type === "arrow") {
			const start = container.points[0];
			const end = container.points[container.points.length - 1] ?? start;
			return {
				...element,
				x: (start.x + end.x) / 2,
				y: (start.y + end.y) / 2,
			};
		}
		return element;
	});
}

function computedCanvasBounds(elements: readonly CanvasElement[]): {
	readonly height: number;
	readonly width: number;
} {
	let maxX = 1;
	let maxY = 1;
	for (const element of elements) {
		if (isPositioned(element)) {
			const bounds = elementBounds(element);
			maxX = Math.max(maxX, bounds.x + bounds.width);
			maxY = Math.max(maxY, bounds.y + bounds.height);
		} else if (element.type === "arrow" || element.type === "line") {
			for (const point of element.points) {
				maxX = Math.max(maxX, point.x);
				maxY = Math.max(maxY, point.y);
			}
		}
	}
	return { width: maxX + 48, height: maxY + 48 };
}

/** Resolve layout primitives and bindings into a deterministic canonical scene. */
export function compileCanvasSpec(canvas: CanvasSpec): CanvasSpec {
	let elements = [...canvas.elements];
	for (const layout of canvas.layouts) {
		elements = compileLayout(elements, layout);
	}
	elements = synchronizeBindings(elements);
	const bounds = computedCanvasBounds(elements);
	const orderedIds = canvas.zOrder.length
		? [...canvas.zOrder]
		: elements
				.map((element, index) => ({ element, index }))
				.sort(
					(left, right) =>
						(left.element.zIndex ?? left.index) - (right.element.zIndex ?? right.index),
				)
				.map(({ element }) => element.id);
	return {
		...canvas,
		width: Math.max(canvas.width, bounds.width),
		height: Math.max(canvas.height, bounds.height),
		elements,
		zOrder: orderedIds,
	};
}
