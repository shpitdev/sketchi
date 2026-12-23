import {
	type CanvasConnectorElement,
	type CanvasElement,
	type CanvasPoint,
	type CanvasShapeElement,
	type CanvasSpec,
	type CanvasTextElement,
	canvasBoundTextBox,
	canvasNodeIconBand,
	connectorEndpoints,
	estimateTextWidth,
	isCanvasComposedShape,
	withoutCanvasElements,
	wrappedLabelWidth,
	wrapTextToWidth,
} from "@sketchi/drawing";

import {
	besideRoute,
	followedRoutes,
	labelOnRoute,
	middleOfRoute,
	routeBetween,
} from "./connector-routes";

export interface Box {
	readonly height: number;
	readonly width: number;
	readonly x: number;
	readonly y: number;
}

export type NewShape = "diamond" | "ellipse" | "rectangle";

const LINE_HEIGHT = 1.35;
const LABEL_FONT_SIZE = 14;
const CONNECTOR_LABEL = { fontSize: 13, maxWidth: 80 } as const;
const LABEL_PADDING = 36;
export const NEW_SHAPE_SIZE = { width: 184, height: 72 } as const;
const MINIMUM_SIDE = 32;
const FREE_TEXT_MAX_WIDTH = 320;

export const elementById = (canvas: CanvasSpec, id: string) =>
	canvas.elements.find((element) => element.id === id);

function replaced(
	canvas: CanvasSpec,
	replace: (element: CanvasElement) => CanvasElement,
): CanvasSpec {
	return { ...canvas, elements: canvas.elements.map(replace) };
}

function added(canvas: CanvasSpec, elements: readonly CanvasElement[]): CanvasSpec {
	return {
		...canvas,
		elements: [...canvas.elements, ...elements],
		zOrder: [...canvas.zOrder, ...elements.map(({ id }) => id)],
	};
}

export function labelOf(canvas: CanvasSpec, ownerId: string): CanvasTextElement | undefined {
	return canvas.elements.find(
		(element): element is CanvasTextElement =>
			element.type === "text" &&
			(element.containerId === ownerId || element.id === `${ownerId}:label`),
	);
}

/** The shape or connector a label belongs to; a free text has none. */
export function labelOwner(canvas: CanvasSpec, text: CanvasTextElement): string | undefined {
	if (text.containerId !== undefined) return text.containerId;
	const ownerId = text.id.endsWith(":label") ? text.id.slice(0, -":label".length) : undefined;
	return ownerId !== undefined && elementById(canvas, ownerId) ? ownerId : undefined;
}

const labelWidth = (text: CanvasTextElement) =>
	wrappedLabelWidth(text.text, text.fontSize, text.maxWidth ?? CONNECTOR_LABEL.maxWidth);

const labelHeight = ({ fontSize, lineHeight, text }: CanvasTextElement) =>
	Math.ceil(text.split("\n").length * fontSize * Math.max(lineHeight ?? 0, LINE_HEIGHT));

/** Moves connectors and their labels to where the shapes of `after` have gone since `before`. */
function withConnectorsFollowing(before: CanvasSpec, after: CanvasSpec): CanvasSpec {
	const routes = followedRoutes(before, after);
	if (routes.size === 0) return after;
	return replaced(after, (element) => {
		if (element.type === "arrow") {
			const points = routes.get(element.id);
			return points ? { ...element, points } : element;
		}
		if (element.type !== "text") return element;
		const ownerId = labelOwner(after, element);
		const route = ownerId === undefined ? undefined : routes.get(ownerId);
		const owner = ownerId === undefined ? undefined : elementById(before, ownerId);
		return route && owner?.type === "arrow"
			? { ...element, ...labelOnRoute(owner.points, route, element, labelWidth(element)) }
			: element;
	});
}

export function moveElements(
	canvas: CanvasSpec,
	ids: ReadonlySet<string>,
	delta: CanvasPoint,
): CanvasSpec {
	if (delta.x === 0 && delta.y === 0) return canvas;
	const shift = <P extends CanvasPoint>(point: P): P => ({
		...point,
		x: point.x + delta.x,
		y: point.y + delta.y,
	});
	const moves = (element: CanvasElement): boolean =>
		ids.has(element.id) || (element.frameId !== undefined && ids.has(element.frameId));
	const shifted = replaced(canvas, (element) => {
		if (element.type === "arrow") return element;
		if (element.type === "line")
			return moves(element)
				? { ...element, points: element.points.map(shift) as typeof element.points }
				: element;
		if (element.type !== "text") return moves(element) ? shift(element) : element;
		const ownerId = labelOwner(canvas, element);
		const owner = ownerId === undefined ? element : elementById(canvas, ownerId);
		return owner && owner.type !== "arrow" && moves(owner) ? shift(element) : element;
	});
	return withConnectorsFollowing(canvas, shifted);
}

/** Joins what moved to the frame it now sits in: Excalidraw clips a frame's members to its edges. */
export function reframed(canvas: CanvasSpec, ids: ReadonlySet<string>): CanvasSpec {
	const frames = canvas.elements.filter((element) => element.type === "frame").toReversed();
	if (frames.length === 0) return canvas;
	const homes = new Map<string, string | undefined>();
	for (const element of canvas.elements) {
		if (!ids.has(element.id) || element.type === "arrow" || element.type === "frame") continue;
		const points = element.type === "line" ? element.points : [element];
		const { height, width } =
			element.type === "line" || element.type === "text" ? { height: 0, width: 0 } : element;
		const x = points.reduce((sum, point) => sum + point.x, 0) / points.length + width / 2;
		const y = points.reduce((sum, point) => sum + point.y, 0) / points.length + height / 2;
		const home = frames.find(
			(frame) =>
				x >= frame.x && x <= frame.x + frame.width && y >= frame.y && y <= frame.y + frame.height,
		);
		homes.set(element.id, home?.id);
	}
	const inFrame = <E extends CanvasElement>(element: E, home: string | undefined): E => {
		if (element.frameId === home) return element;
		const { frameId: _frameId, ...free } = element;
		return (home === undefined ? free : { ...free, frameId: home }) as E;
	};
	const joined = replaced(canvas, (element) => {
		const ownerId = element.type === "text" ? labelOwner(canvas, element) : undefined;
		const key = ownerId ?? element.id;
		return homes.has(key) ? inFrame(element, homes.get(key)) : element;
	});
	const ends = connectorEndpoints(joined.elements);
	return replaced(joined, (element) => {
		if (element.type !== "arrow" || element.frameId === undefined) return element;
		const stays = [element.sourceNodeId, element.targetNodeId].every(
			(nodeId) => ends.get(nodeId)?.frameId === element.frameId,
		);
		return stays ? element : inFrame(element, undefined);
	});
}

export function moveLabel(canvas: CanvasSpec, labelId: string, delta: CanvasPoint): CanvasSpec {
	return replaced(canvas, (element) =>
		element.id === labelId && element.type === "text"
			? { ...element, x: element.x + delta.x, y: element.y + delta.y }
			: element,
	);
}

/** Excalidraw re-wraps a bound label to the box inside its shape, so wrap no wider than that. */
function wrapWidth(
	{ icon, shape }: CanvasShapeElement,
	{ fontSize }: CanvasTextElement,
	width: number,
	maxWidth: number,
): number {
	const inside = canvasBoundTextBox({ shape, width, height: width }).width;
	const spare = icon || isCanvasComposedShape(shape) ? 0 : fontSize;
	return Math.max(fontSize, Math.min(maxWidth, inside + spare));
}

/** A renderer stores its wrapping as line breaks; undo those, but keep breaks a person typed. */
function unwrapped(label: CanvasTextElement, node?: CanvasShapeElement): string {
	const { fontSize, maxWidth, text } = label;
	if (maxWidth === undefined) return text;
	const joined = text.replaceAll("\n", " ");
	const width = node ? wrapWidth(node, label, node.width, maxWidth) : maxWidth;
	return wrapTextToWidth(joined, width, fontSize) === text ? joined : text;
}

/** Whole pixels for a side that changed; a side left alone keeps its exact size. */
const settled = (size: number, before: number) =>
	Math.abs(size - before) < 0.01 ? before : Math.round(size);

interface FittedLabel {
	readonly height: number;
	readonly maxWidth: number;
	readonly text: string;
	readonly width: number;
}

/** The smallest box at least `size` that holds the label inside the shape's outline. */
function fitted(
	node: CanvasShapeElement,
	label: CanvasTextElement,
	text: string,
	size: { readonly height: number; readonly width: number },
): FittedLabel {
	const padding = label.maxWidth === undefined ? LABEL_PADDING : node.width - label.maxWidth;
	let width = Math.max(Math.min(MINIMUM_SIDE, node.width), settled(size.width, node.width));
	const room = () => wrapWidth(node, label, width, width - padding);
	const wrap = () => wrapTextToWidth(text, room(), label.fontSize);
	let wrapped = wrap();
	while (estimateTextWidth(wrapped, label.fontSize) > room()) {
		width += 4;
		wrapped = wrap();
	}
	const textHeight = labelHeight({ ...label, text: wrapped });
	const inside = textHeight + canvasNodeIconBand(node.icon);
	let height = Math.max(settled(size.height, node.height), textHeight + 18);
	while (canvasBoundTextBox({ shape: node.shape, width, height }).height < inside) height += 1;
	return { height, maxWidth: width - padding, text: wrapped, width };
}

/** Carries a grouped part, such as a table's rows, along with the shape it sits inside. */
function rescaled(part: CanvasElement, from: Box, to: Box): CanvasElement {
	const [across, down] = [to.width / from.width, to.height / from.height];
	const at = ({ x, y }: CanvasPoint) => ({
		x: to.x + (x - from.x) * across,
		y: to.y + (y - from.y) * down,
	});
	if (part.type === "arrow") return part;
	if (part.type === "line") return { ...part, points: part.points.map(at) as typeof part.points };
	if (part.type === "text") {
		const point = at(part);
		return { ...part, y: point.y, x: part.textAlign === "left" ? to.x + part.x - from.x : point.x };
	}
	const keepsSize = part.type === "icon" || (part.type === "node" && part.shape === "circle");
	const [width, height] = keepsSize
		? [part.width, part.height]
		: [part.width * across, part.height * down];
	const middle = at({ x: part.x + part.width / 2, y: part.y + part.height / 2 });
	return { ...part, x: middle.x - width / 2, y: middle.y - height / 2, width, height };
}

function sitsInside(part: CanvasElement, node: CanvasShapeElement): boolean {
	if (part.type === "arrow" || !part.groupIds?.some((id) => node.groupIds?.includes(id)))
		return false;
	const inside = ({ x, y }: CanvasPoint) =>
		x >= node.x && x <= node.x + node.width && y >= node.y && y <= node.y + node.height;
	if (part.type === "text") return inside(part);
	if (part.type === "line") return part.points.every(inside);
	return inside(part) && inside({ x: part.x + part.width, y: part.y + part.height });
}

function withNodeBox(
	canvas: CanvasSpec,
	node: CanvasShapeElement,
	box: Box,
	label?: { readonly text: string; readonly wrapped: string; readonly maxWidth: number },
): CanvasSpec {
	const labelId = labelOf(canvas, node.id)?.id;
	const next = replaced(canvas, (element) => {
		if (element.id === node.id && element.type === "node")
			return {
				...element,
				...box,
				...(label ? { label: label.text } : {}),
				...(element.points
					? {
							points: element.points.map((point) => ({
								x: (point.x * box.width) / node.width,
								y: (point.y * box.height) / node.height,
							})) as NonNullable<CanvasShapeElement["points"]>,
						}
					: {}),
			};
		if (element.id === labelId && element.type === "text") {
			const align = element.verticalAlign ?? "middle";
			const held = { bottom: 1, middle: 0.5, top: 0 }[align];
			return {
				...element,
				x: box.x + box.width / 2,
				y: box.y + box.height * held + (element.y - node.y - node.height * held),
				...(label ? { text: label.wrapped, maxWidth: label.maxWidth } : {}),
			};
		}
		return sitsInside(element, node) ? rescaled(element, node, box) : element;
	});
	return withConnectorsFollowing(canvas, next);
}

/** The smallest a shape can get before the text grouped inside it, such as a table's rows, spills out. */
function smallestAround(canvas: CanvasSpec, node: CanvasShapeElement): readonly [number, number] {
	let [across, down] = [0, 0];
	const hold = (text: CanvasTextElement, box: Box) => {
		const width = labelWidth(text);
		const height = labelHeight(text);
		const [x, y] = [text.x - box.x, text.y - box.y];
		across = Math.max(
			across,
			text.textAlign === "left"
				? (x + width / 2) / box.width
				: (width / 2 + 12) / Math.min(x, box.width - x),
		);
		down = Math.max(down, height / 2 / Math.min(y, box.height - y));
	};
	for (const part of canvas.elements) {
		if (part.id === node.id || !sitsInside(part, node)) continue;
		if (part.type === "text" && part.containerId === undefined) hold(part, node);
		const label = part.type === "node" ? labelOf(canvas, part.id) : undefined;
		if (part.type !== "node" || !label) continue;
		across = Math.max(across, (labelWidth(label) + 24) / part.width);
		down = Math.max(down, (labelHeight(label) + 18) / part.height);
	}
	return [
		Math.min(node.width, Math.max(Math.ceil(node.width * across), MINIMUM_SIDE)),
		Math.min(node.height, Math.max(Math.ceil(node.height * down), MINIMUM_SIDE)),
	];
}

export interface ResizeEdges {
	readonly x: -1 | 0 | 1;
	readonly y: -1 | 0 | 1;
}

/** Drags the given edges by `delta`; the opposite edges stay where they are. */
export function resizeNode(
	canvas: CanvasSpec,
	nodeId: string,
	edges: ResizeEdges,
	delta: CanvasPoint,
	keepRatio: boolean,
): CanvasSpec {
	const node = elementById(canvas, nodeId);
	if (node?.type !== "node") return canvas;
	const [narrowest, shortest] = smallestAround(canvas, node);
	let width = Math.max(narrowest, node.width + edges.x * delta.x);
	let height = Math.max(shortest, node.height + edges.y * delta.y);
	if (keepRatio) {
		const scale =
			edges.x === 0
				? height / node.height
				: edges.y === 0
					? width / node.width
					: Math.max(width / node.width, height / node.height);
		width = node.width * scale;
		height = node.height * scale;
	}
	const label = labelOf(canvas, nodeId);
	const text = label && unwrapped(label, node);
	const size =
		label && text !== undefined ? fitted(node, label, text, { width, height }) : undefined;
	width = size?.width ?? settled(width, node.width);
	height = size?.height ?? settled(height, node.height);
	return withNodeBox(
		canvas,
		node,
		{
			x: edges.x < 0 ? node.x + node.width - width : node.x,
			y: edges.y < 0 ? node.y + node.height - height : node.y,
			width,
			height,
		},
		size && text !== undefined ? { text, wrapped: size.text, maxWidth: size.maxWidth } : undefined,
	);
}

/** The text a person edits, or undefined when the element carries no label of its own. */
export function editableText(canvas: CanvasSpec, id: string): string | undefined {
	const element = elementById(canvas, id);
	if (element?.type === "text") return unwrapped(element);
	if (element?.type === "frame") return element.name ?? "";
	if (element?.type !== "node" && element?.type !== "arrow") return undefined;
	const label = labelOf(canvas, id);
	if (label) return unwrapped(label, element.type === "node" ? element : undefined);
	return element.type === "arrow" ? "" : undefined;
}

function renameConnector(
	canvas: CanvasSpec,
	connector: CanvasConnectorElement,
	text: string,
): CanvasSpec {
	const existing = labelOf(canvas, connector.id);
	if (text === "") {
		const { label: _label, ...unlabelled } = connector;
		const cleared = replaced(canvas, (element) =>
			element.id === connector.id ? unlabelled : element,
		);
		return existing ? withoutCanvasElements(cleared, new Set([existing.id])) : cleared;
	}
	const { fontSize, maxWidth } = existing
		? { fontSize: existing.fontSize, maxWidth: existing.maxWidth ?? CONNECTOR_LABEL.maxWidth }
		: CONNECTOR_LABEL;
	const wrapped = wrapTextToWidth(text, maxWidth, fontSize);
	const width = wrappedLabelWidth(wrapped, fontSize, maxWidth);
	// Excalidraw moves an arrow and its label together only when they share a group.
	const groupIds = connector.groupIds?.length ? connector.groupIds : [`branch:${connector.edgeId}`];
	const labelled = replaced(canvas, (element) => {
		if (element.id === connector.id) return { ...connector, groupIds, label: text };
		if (element.id !== existing?.id || element.type !== "text") return element;
		const isLeftAligned = element.textAlign === "left";
		return {
			...element,
			text: wrapped,
			x: isLeftAligned ? element.x + (width - labelWidth(element)) / 2 : element.x,
		};
	});
	if (existing) return labelled;
	const { point, upright } = middleOfRoute(connector.points);
	return added(labelled, [
		{
			type: "text",
			id: `${connector.id}:label`,
			text: wrapped,
			fontSize,
			maxWidth,
			groupIds,
			...(upright ? { textAlign: "left" as const } : {}),
			...besideRoute(point, upright, width),
		},
	]);
}

function renameText(canvas: CanvasSpec, element: CanvasTextElement, text: string): CanvasSpec {
	const { fontSize, textAlign } = element;
	const maxWidth = Math.max(
		element.maxWidth ?? 160,
		Math.min(FREE_TEXT_MAX_WIDTH, Math.ceil(estimateTextWidth(text, fontSize))),
	);
	const wrapped = wrapTextToWidth(text, maxWidth, fontSize);
	const grown = wrappedLabelWidth(wrapped, fontSize, maxWidth) - labelWidth(element);
	const shift = { center: 0, left: grown / 2, right: -grown / 2 }[textAlign ?? "center"];
	return replaced(canvas, (other) =>
		other.id === element.id && other.type === "text"
			? { ...other, text: wrapped, maxWidth, x: other.x + shift }
			: other,
	);
}

export function renameElement(canvas: CanvasSpec, id: string, input: string): CanvasSpec {
	const text = input.trim();
	const element = elementById(canvas, id);
	if (!element || editableText(canvas, id) === text) return canvas;
	if (element.type === "arrow") return renameConnector(canvas, element, text);
	if (text === "") return canvas;
	if (element.type === "frame")
		return replaced(canvas, (frame) =>
			frame.id === id && frame.type === "frame" ? { ...frame, name: text } : frame,
		);
	if (element.type === "text") return renameText(canvas, element, text);
	const label = labelOf(canvas, id);
	if (element.type !== "node" || !label) return canvas;
	const size = fitted(element, label, text, element);
	return withNodeBox(
		canvas,
		element,
		{
			x: element.x - (size.width - element.width) / 2,
			y: element.y - (size.height - element.height) / 2,
			width: size.width,
			height: size.height,
		},
		{ text, wrapped: size.text, maxWidth: size.maxWidth },
	);
}

function unusedId(taken: ReadonlySet<string>, base: string): string {
	if (!taken.has(base)) return base;
	let suffix = 2;
	while (taken.has(`${base}-${suffix}`)) suffix += 1;
	return `${base}-${suffix}`;
}

const takenIds = ({ elements }: CanvasSpec): Set<string> =>
	new Set(
		elements.flatMap((element) => [
			element.id,
			...(element.type === "node" ? [element.nodeId] : []),
			...(element.type === "arrow" ? [element.edgeId] : []),
			...(element.groupIds ?? []),
		]),
	);

export interface Created {
	readonly canvas: CanvasSpec;
	readonly id: string;
}

export function createNode(canvas: CanvasSpec, shape: NewShape, box: Box): Created {
	const nodeId = unusedId(takenIds(canvas), "shape");
	const id = `node:${nodeId}`;
	const node: CanvasShapeElement = {
		type: "node",
		id,
		nodeId,
		shape,
		...box,
		label: "New shape",
	};
	const label: CanvasTextElement = {
		type: "text",
		id: `label:${nodeId}`,
		containerId: id,
		x: box.x + box.width / 2,
		y: box.y + box.height / 2,
		text: node.label,
		fontSize: LABEL_FONT_SIZE,
		maxWidth: box.width - LABEL_PADDING,
	};
	const created = added(canvas, [node, label]);
	return { canvas: resizeNode(created, id, { x: 1, y: 1 }, { x: 0, y: 0 }, false), id };
}

function connectorStyle(canvas: CanvasSpec, source: CanvasElement | undefined) {
	const connectors = canvas.elements.filter((element) => element.type === "arrow");
	const isCurved = connectors.length > 0 && connectors.every(({ curved }) => curved);
	if (!isCurved) return {};
	const strokeColor = source?.type === "node" ? source.strokeColor : undefined;
	return {
		curved: true,
		endArrowhead: null,
		...(strokeColor === undefined ? {} : { strokeColor }),
	};
}

export function createConnector(
	canvas: CanvasSpec,
	sourceId: string,
	targetId: string,
): Created | undefined {
	const [source, target] = [elementById(canvas, sourceId), elementById(canvas, targetId)];
	if (source?.type !== "node" || target?.type !== "node" || source.id === target.id)
		return undefined;
	const edgeId = unusedId(takenIds(canvas), `${source.nodeId}-${target.nodeId}`);
	const connector: CanvasConnectorElement = {
		type: "arrow",
		id: `edge:${edgeId}`,
		edgeId,
		sourceNodeId: source.nodeId,
		targetNodeId: target.nodeId,
		...connectorStyle(canvas, source),
		points: [
			{ x: source.x, y: source.y },
			{ x: target.x, y: target.y },
		],
	};
	const points = routeBetween(canvas, connector, [source, target]);
	return { canvas: added(canvas, [{ ...connector, points }]), id: connector.id };
}

export function reconnect(
	canvas: CanvasSpec,
	connectorId: string,
	end: "source" | "target",
	nodeElementId: string,
): CanvasSpec {
	const [connector, node] = [elementById(canvas, connectorId), elementById(canvas, nodeElementId)];
	if (connector?.type !== "arrow" || node?.type !== "node") return canvas;
	const next = { ...connector, [`${end}NodeId`]: node.nodeId };
	const ends = connectorEndpoints(canvas.elements);
	const [source, target] = [ends.get(next.sourceNodeId), ends.get(next.targetNodeId)];
	if (!source || !target || source.id === target.id || connector[`${end}NodeId`] === node.nodeId)
		return canvas;
	const points = routeBetween(canvas, next, [source, target]);
	const labelId = labelOf(canvas, connectorId)?.id;
	return replaced(canvas, (element) => {
		if (element.id === connectorId) return { ...next, points };
		return element.id === labelId && element.type === "text"
			? { ...element, ...labelOnRoute(connector.points, points, element, labelWidth(element)) }
			: element;
	});
}

export function deleteElements(canvas: CanvasSpec, ids: ReadonlySet<string>): CanvasSpec {
	const nodeIds = new Set(
		canvas.elements.flatMap((element) =>
			ids.has(element.id) &&
			(element.type === "node" || element.type === "frame") &&
			element.nodeId !== undefined
				? [element.nodeId]
				: [],
		),
	);
	const gone = new Set(
		canvas.elements.flatMap((element) =>
			ids.has(element.id) ||
			(element.frameId !== undefined && ids.has(element.frameId)) ||
			(element.type === "arrow" &&
				(nodeIds.has(element.sourceNodeId) || nodeIds.has(element.targetNodeId)))
				? [element.id]
				: [],
		),
	);
	for (const element of canvas.elements) {
		const ownerId = element.type === "text" ? labelOwner(canvas, element) : undefined;
		if (ownerId !== undefined && gone.has(ownerId)) gone.add(element.id);
	}
	const kept = withoutCanvasElements(canvas, gone);
	return replaced(kept, (element) => {
		if (element.type !== "line") return element;
		const { endBinding, startBinding, ...line } = element;
		return {
			...line,
			...(startBinding && !gone.has(startBinding.elementId) ? { startBinding } : {}),
			...(endBinding && !gone.has(endBinding.elementId) ? { endBinding } : {}),
		};
	});
}

/** A frame stands for everything drawn in it. */
export function withFrameMembers(canvas: CanvasSpec, ids: ReadonlySet<string>): Set<string> {
	return new Set([
		...ids,
		...canvas.elements.flatMap(({ frameId, id }) =>
			frameId !== undefined && ids.has(frameId) ? [id] : [],
		),
	]);
}

/** The selected elements with their labels, ready to insert elsewhere; loose connectors stay behind. */
export function fragmentOf(canvas: CanvasSpec, selected: ReadonlySet<string>): CanvasElement[] {
	const ids = withFrameMembers(canvas, selected);
	const nodeIds = new Set(
		canvas.elements.flatMap((element) =>
			(element.type === "node" || element.type === "frame") &&
			element.nodeId !== undefined &&
			ids.has(element.id)
				? [element.nodeId]
				: [],
		),
	);
	const taken = new Set(
		canvas.elements.flatMap((element) =>
			ids.has(element.id) &&
			(element.type !== "arrow" ||
				(nodeIds.has(element.sourceNodeId) && nodeIds.has(element.targetNodeId)))
				? [element.id]
				: [],
		),
	);
	return canvas.elements.filter((element) => {
		const ownerId = element.type === "text" ? labelOwner(canvas, element) : undefined;
		return taken.has(ownerId ?? element.id);
	});
}

export function insertFragment(
	canvas: CanvasSpec,
	fragment: readonly CanvasElement[],
	offset: CanvasPoint,
): { readonly canvas: CanvasSpec; readonly ids: readonly string[] } {
	const taken = takenIds(canvas);
	const renamed = new Map<string, string>();
	const fresh = (id: string): string => {
		const known = renamed.get(id);
		if (known !== undefined) return known;
		const next = unusedId(taken, id);
		taken.add(next);
		renamed.set(id, next);
		return next;
	};
	const shift = <P extends CanvasPoint>(point: P): P => ({
		...point,
		x: point.x + offset.x,
		y: point.y + offset.y,
	});
	const frames = new Set(fragment.flatMap(({ id, type }) => (type === "frame" ? [id] : [])));
	const homeOf = (frameId: string | undefined) => {
		if (frameId === undefined) return {};
		if (frames.has(frameId)) return { frameId: fresh(frameId) };
		return elementById(canvas, frameId) ? { frameId } : {};
	};
	const owners = fragment.filter(({ type }) => type !== "text");
	const copies = [...owners, ...fragment.filter(({ type }) => type === "text")].map(
		({ frameId, ...element }): CanvasElement => {
			const label = element.type === "text" && element.id.endsWith(":label");
			const ownerId = label ? renamed.get(element.id.slice(0, -":label".length)) : undefined;
			const common = {
				id: ownerId === undefined ? fresh(element.id) : `${ownerId}:label`,
				...(element.groupIds ? { groupIds: element.groupIds.map(fresh) } : {}),
				...homeOf(frameId),
			};
			if (element.type === "arrow")
				return {
					...element,
					...common,
					edgeId: fresh(element.edgeId),
					sourceNodeId: fresh(element.sourceNodeId),
					targetNodeId: fresh(element.targetNodeId),
					points: element.points.map(shift) as typeof element.points,
				};
			if (element.type === "line") {
				const { endBinding: _end, startBinding: _start, ...line } = element;
				return { ...line, ...common, points: line.points.map(shift) as typeof line.points };
			}
			if (element.type === "node")
				return { ...shift(element), ...common, nodeId: fresh(element.nodeId) };
			if (element.type === "text")
				return {
					...shift(element),
					...common,
					...(element.containerId === undefined ? {} : { containerId: fresh(element.containerId) }),
				};
			if (element.type === "frame" && element.nodeId !== undefined)
				return { ...shift(element), ...common, nodeId: fresh(element.nodeId) };
			return { ...shift(element), ...common };
		},
	);
	const next = added(canvas, copies);
	const owned = (copy: CanvasElement) =>
		copy.type === "text" && labelOwner(next, copy) !== undefined;
	return { canvas: next, ids: copies.filter((copy) => !owned(copy)).map(({ id }) => id) };
}
