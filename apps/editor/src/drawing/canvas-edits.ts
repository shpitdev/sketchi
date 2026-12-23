import {
	type CanvasConnectorElement,
	type CanvasPoint,
	type CanvasShapeElement,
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
	reattachedRoute,
	labelOnRoute,
	middleOfRoute,
	routeBetween,
} from "./connector-routes";
import {
	type EditableCanvas,
	type EditableElement,
	type EditableText,
	sourceTextOf,
	withWrappedText,
} from "./editable-canvas";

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

export const elementById = (canvas: EditableCanvas, id: string) =>
	canvas.elements.find((element) => element.id === id);

function replaced(
	canvas: EditableCanvas,
	replace: (element: EditableElement) => EditableElement,
): EditableCanvas {
	return { ...canvas, elements: canvas.elements.map(replace) };
}

function added(canvas: EditableCanvas, elements: readonly EditableElement[]): EditableCanvas {
	return {
		...canvas,
		elements: [...canvas.elements, ...elements],
		zOrder: [...canvas.zOrder, ...elements.map(({ id }) => id)],
	};
}

export function labelOf(canvas: EditableCanvas, ownerId: string): EditableText | undefined {
	return canvas.elements.find(
		(element): element is EditableText =>
			element.type === "text" &&
			(element.containerId === ownerId || element.id === `${ownerId}:label`),
	);
}

/** The shape or connector a label belongs to; a free text has none. */
export function labelOwner(canvas: EditableCanvas, text: EditableText): string | undefined {
	if (text.containerId !== undefined) return text.containerId;
	const ownerId = text.id.endsWith(":label") ? text.id.slice(0, -":label".length) : undefined;
	return ownerId !== undefined && elementById(canvas, ownerId) ? ownerId : undefined;
}

const labelWidth = (text: EditableText) =>
	wrappedLabelWidth(text.text, text.fontSize, text.maxWidth ?? CONNECTOR_LABEL.maxWidth);

const labelHeight = ({ fontSize, lineHeight, text }: EditableText) =>
	Math.ceil(text.split("\n").length * fontSize * Math.max(lineHeight ?? 0, LINE_HEIGHT));

/** Moves connectors and their labels to where the shapes of `after` have gone since `before`. */
function withConnectorsFollowing(before: EditableCanvas, after: EditableCanvas): EditableCanvas {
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
	canvas: EditableCanvas,
	ids: ReadonlySet<string>,
	delta: CanvasPoint,
): EditableCanvas {
	if (delta.x === 0 && delta.y === 0) return canvas;
	const shift = <P extends CanvasPoint>(point: P): P => ({
		...point,
		x: point.x + delta.x,
		y: point.y + delta.y,
	});
	const moves = (element: EditableElement): boolean =>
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
export function reframed(canvas: EditableCanvas, ids: ReadonlySet<string>): EditableCanvas {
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
	const inFrame = <E extends EditableElement>(element: E, home: string | undefined): E => {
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

export function moveLabel(
	canvas: EditableCanvas,
	labelId: string,
	delta: CanvasPoint,
): EditableCanvas {
	return replaced(canvas, (element) =>
		element.id === labelId && element.type === "text"
			? { ...element, x: element.x + delta.x, y: element.y + delta.y }
			: element,
	);
}

/** Excalidraw re-wraps a bound label to the box inside its shape, so wrap no wider than that. */
function wrapWidth(
	{ icon, shape }: CanvasShapeElement,
	{ fontSize }: EditableText,
	width: number,
	maxWidth: number,
): number {
	const inside = canvasBoundTextBox({ shape, width, height: width }).width;
	const spare = icon || isCanvasComposedShape(shape) ? 0 : fontSize;
	return Math.max(fontSize, Math.min(maxWidth, inside + spare));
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

/** The smallest box at least `size` that holds the label; at the same width its wrapping stays. */
function fitted(
	node: CanvasShapeElement,
	label: EditableText,
	text: string,
	size: { readonly height: number; readonly width: number },
): FittedLabel {
	const padding = label.maxWidth === undefined ? LABEL_PADDING : node.width - label.maxWidth;
	let width = Math.max(Math.min(MINIMUM_SIDE, node.width), settled(size.width, node.width));
	const room = () => wrapWidth(node, label, width, width - padding);
	const wrap = () =>
		width === node.width && text === sourceTextOf(label)
			? label.text
			: wrapTextToWidth(text, room(), label.fontSize);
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
function rescaled(part: EditableElement, from: Box, to: Box): EditableElement {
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

function sitsInside(part: EditableElement, node: CanvasShapeElement): boolean {
	if (part.type === "arrow" || !part.groupIds?.some((id) => node.groupIds?.includes(id)))
		return false;
	const inside = ({ x, y }: CanvasPoint) =>
		x >= node.x && x <= node.x + node.width && y >= node.y && y <= node.y + node.height;
	if (part.type === "text") return inside(part);
	if (part.type === "line") return part.points.every(inside);
	return inside(part) && inside({ x: part.x + part.width, y: part.y + part.height });
}

function withNodeBox(
	canvas: EditableCanvas,
	node: CanvasShapeElement,
	box: Box,
	label?: { readonly maxWidth: number; readonly sourceText: string; readonly text: string },
): EditableCanvas {
	const labelId = labelOf(canvas, node.id)?.id;
	const next = replaced(canvas, (element) => {
		if (element.id === node.id && element.type === "node")
			return {
				...element,
				...box,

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
				...(label ? withWrappedText(element, label.text, label.sourceText) : element),
				x: box.x + box.width / 2,
				y: box.y + box.height * held + (element.y - node.y - node.height * held),
				...(label ? { maxWidth: label.maxWidth } : {}),
			};
		}
		return sitsInside(element, node) ? rescaled(element, node, box) : element;
	});
	return withConnectorsFollowing(canvas, next);
}

/** The smallest a shape can get before the text grouped inside it, such as a table's rows, spills out. */
function smallestAround(
	canvas: EditableCanvas,
	node: CanvasShapeElement,
): readonly [number, number] {
	let [across, down] = [0, 0];
	const hold = (text: EditableText, box: Box) => {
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
	canvas: EditableCanvas,
	nodeId: string,
	edges: ResizeEdges,
	delta: CanvasPoint,
	keepRatio: boolean,
): EditableCanvas {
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
	const size = label && fitted(node, label, sourceTextOf(label), { width, height });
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
		label && size
			? { maxWidth: size.maxWidth, sourceText: sourceTextOf(label), text: size.text }
			: undefined,
	);
}

/** The text a person edits, or undefined when the element carries no label of its own. */
export function editableText(canvas: EditableCanvas, id: string): string | undefined {
	const element = elementById(canvas, id);
	if (element?.type === "text") return sourceTextOf(element);
	if (element?.type === "frame") return element.name ?? "";
	if (element?.type !== "node" && element?.type !== "arrow") return undefined;
	const label = labelOf(canvas, id);
	if (label) return sourceTextOf(label);
	return element.type === "arrow" ? "" : undefined;
}

function renameConnector(
	canvas: EditableCanvas,
	connector: CanvasConnectorElement,
	text: string,
): EditableCanvas {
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
			...withWrappedText(element, wrapped, text),
			x: isLeftAligned ? element.x + (width - labelWidth(element)) / 2 : element.x,
		};
	});
	if (existing) return labelled;
	const { point, upright } = middleOfRoute(connector.points);
	const label: EditableText = {
		type: "text",
		id: `${connector.id}:label`,
		text: wrapped,
		fontSize,
		maxWidth,
		groupIds,
		...(upright ? { textAlign: "left" as const } : {}),
		...besideRoute(point, upright, width),
	};
	return added(labelled, [withWrappedText(label, wrapped, text)]);
}

function renameText(canvas: EditableCanvas, element: EditableText, text: string): EditableCanvas {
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
			? { ...withWrappedText(other, wrapped, text), maxWidth, x: other.x + shift }
			: other,
	);
}

export function renameElement(canvas: EditableCanvas, id: string, input: string): EditableCanvas {
	const element = elementById(canvas, id);
	if (!element || editableText(canvas, id) === input) return canvas;
	const text = input.trim() === "" ? "" : input.replaceAll(/^[ \t]+|[ \t]+$/gu, "");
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
	const renamed = replaced(canvas, (node) => (node.id === id ? { ...element, label: text } : node));
	return withNodeBox(
		renamed,
		element,
		{
			x: element.x - (size.width - element.width) / 2,
			y: element.y - (size.height - element.height) / 2,
			width: size.width,
			height: size.height,
		},
		{ maxWidth: size.maxWidth, sourceText: text, text: size.text },
	);
}

function unusedId(taken: ReadonlySet<string>, base: string): string {
	if (!taken.has(base)) return base;
	let suffix = 2;
	while (taken.has(`${base}-${suffix}`)) suffix += 1;
	return `${base}-${suffix}`;
}

const takenIds = ({ elements }: EditableCanvas): Set<string> =>
	new Set(
		elements.flatMap((element) => [
			element.id,
			...(element.type === "node" ? [element.nodeId] : []),
			...(element.type === "arrow" ? [element.edgeId] : []),
			...(element.groupIds ?? []),
		]),
	);

export interface Created {
	readonly canvas: EditableCanvas;
	readonly id: string;
}

export function createNode(canvas: EditableCanvas, shape: NewShape, box: Box): Created {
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
	const blank: EditableText = {
		type: "text",
		id: `label:${nodeId}`,
		containerId: id,
		x: box.x,
		y: box.y,
		text: " ",
		fontSize: LABEL_FONT_SIZE,
		maxWidth: box.width - LABEL_PADDING,
	};
	const { height, maxWidth, text, width } = fitted(node, blank, node.label, box);
	const label: EditableText = {
		...withWrappedText(blank, text, node.label),
		x: box.x + width / 2,
		y: box.y + height / 2,
		maxWidth,
	};
	return { canvas: added(canvas, [{ ...node, height, width }, label]), id };
}

function connectorStyle(canvas: EditableCanvas, source: EditableElement | undefined) {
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
	canvas: EditableCanvas,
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
	canvas: EditableCanvas,
	connectorId: string,
	end: "source" | "target",
	nodeElementId: string,
): EditableCanvas {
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

const nodeIdsIn = (canvas: EditableCanvas, ids: ReadonlySet<string>): Set<string> =>
	new Set(
		canvas.elements.flatMap((element) =>
			ids.has(element.id) &&
			(element.type === "node" || element.type === "frame") &&
			element.nodeId !== undefined
				? [element.nodeId]
				: [],
		),
	);

/** A frame stands for everything drawn in it, connectors between its members included. */
export function withFrameMembers(
	canvas: EditableCanvas,
	ids: ReadonlySet<string>,
): ReadonlySet<string> {
	const members = canvas.elements.filter(
		({ frameId }) => frameId !== undefined && ids.has(frameId),
	);
	if (members.length === 0) return ids;
	const inside = nodeIdsIn(canvas, new Set(members.map(({ id }) => id)));
	const connectors = canvas.elements.filter(
		(element) =>
			element.type === "arrow" &&
			inside.has(element.sourceNodeId) &&
			inside.has(element.targetNodeId),
	);
	return new Set([...ids, ...[...members, ...connectors].map(({ id }) => id)]);
}

/** Everything that deleting these takes with it: frame members, attached connectors and labels. */
export function deletedWith(canvas: EditableCanvas, selected: ReadonlySet<string>): Set<string> {
	const ids = withFrameMembers(canvas, selected);
	const nodeIds = nodeIdsIn(canvas, ids);
	const gone = new Set(ids);
	for (const element of canvas.elements)
		if (
			element.type === "arrow" &&
			(nodeIds.has(element.sourceNodeId) || nodeIds.has(element.targetNodeId))
		)
			gone.add(element.id);
	for (const element of canvas.elements) {
		const ownerId = element.type === "text" ? labelOwner(canvas, element) : undefined;
		if (ownerId !== undefined && gone.has(ownerId)) gone.add(element.id);
	}
	return gone;
}

export function deleteElements(
	canvas: EditableCanvas,
	selected: ReadonlySet<string>,
): EditableCanvas {
	const gone = deletedWith(canvas, selected);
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

/** Elements taken from a drawing, with the drawing they came from. */
export interface Fragment {
	readonly elements: readonly EditableElement[];
	readonly from: EditableCanvas;
}

/** The selected elements with their labels, ready to insert elsewhere. */
export function fragmentOf(canvas: EditableCanvas, selected: ReadonlySet<string>): Fragment {
	const ids = withFrameMembers(canvas, selected);
	const elements = canvas.elements.filter((element) => {
		const ownerId = element.type === "text" ? labelOwner(canvas, element) : undefined;
		return ids.has(ownerId ?? element.id);
	});
	return { elements, from: canvas };
}

/** Routes a copied connector between its shapes here, as it ran between them in `from`. */
function withConnectorReattached(
	canvas: EditableCanvas,
	id: string,
	from: EditableCanvas,
	original: CanvasConnectorElement,
): EditableCanvas {
	const copy = elementById(canvas, id);
	if (copy?.type !== "arrow") return canvas;
	const [then, now] = [connectorEndpoints(from.elements), connectorEndpoints(canvas.elements)];
	const [source, target] = [now.get(copy.sourceNodeId), now.get(copy.targetNodeId)];
	const [oldSource, oldTarget] = [then.get(original.sourceNodeId), then.get(original.targetNodeId)];
	if (!source || !target || !oldSource || !oldTarget) return canvas;
	const points = reattachedRoute(
		canvas,
		{ ...copy, points: original.points },
		[oldSource, oldTarget],
		[source, target],
	);
	const label = labelOf(from, original.id);
	const labelId = labelOf(canvas, id)?.id;
	return replaced(canvas, (element) => {
		if (element.id === id) return { ...copy, points };
		return label && element.id === labelId && element.type === "text"
			? { ...element, ...labelOnRoute(original.points, points, label, labelWidth(label)) }
			: element;
	});
}

export interface Inserted {
	readonly canvas: EditableCanvas;
	readonly ids: readonly string[];
	/** Connectors left behind because a shape they join is not in this drawing. */
	readonly leftOut: number;
}

/**
 * Adds a copy of the fragment, moved by `offset`. In the drawing it came from, a connector whose
 * shape was not copied joins the original shape again.
 */
export function insertFragment(
	canvas: EditableCanvas,
	{ elements: fragment, from }: Fragment,
	offset: CanvasPoint,
	isSameDrawing: boolean,
): Inserted {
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
	const carriedIds = new Set(fragment.map(({ id }) => id));
	const carriedNodeIds = nodeIdsIn(from, carriedIds);
	const present = connectorEndpoints(canvas.elements);
	const isReachable = (nodeId: string) =>
		carriedNodeIds.has(nodeId) || (isSameDrawing && present.has(nodeId));
	const endOf = (nodeId: string) => (carriedNodeIds.has(nodeId) ? fresh(nodeId) : nodeId);
	const homeOf = (frameId: string | undefined) => {
		if (frameId === undefined) return {};
		if (carriedIds.has(frameId)) return { frameId: fresh(frameId) };
		return isSameDrawing && elementById(canvas, frameId) ? { frameId } : {};
	};
	const bindingOf = (binding: { readonly elementId: string } | undefined) =>
		binding && carriedIds.has(binding.elementId)
			? { elementId: fresh(binding.elementId) }
			: undefined;
	const loose = new Set(
		fragment.flatMap((element) =>
			element.type === "arrow" &&
			!(isReachable(element.sourceNodeId) && isReachable(element.targetNodeId))
				? [element.id]
				: [],
		),
	);
	const placed = fragment.filter((element) => {
		const ownerId = element.type === "text" ? labelOwner(from, element) : undefined;
		return !loose.has(ownerId ?? element.id);
	});
	const owners = placed.filter(({ type }) => type !== "text");
	const copies = [...owners, ...placed.filter(({ type }) => type === "text")].map(
		({ frameId, ...element }): EditableElement => {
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
					sourceNodeId: endOf(element.sourceNodeId),
					targetNodeId: endOf(element.targetNodeId),
					points: element.points.map(shift) as typeof element.points,
				};
			if (element.type === "line") {
				const { endBinding, startBinding, ...line } = element;
				const [start, end] = [bindingOf(startBinding), bindingOf(endBinding)];
				return {
					...line,
					...common,
					...(start ? { startBinding: start } : {}),
					...(end ? { endBinding: end } : {}),
					points: line.points.map(shift) as typeof line.points,
				};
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
	let next = added(canvas, copies);
	for (const connector of placed) {
		if (connector.type !== "arrow") continue;
		const { sourceNodeId, targetNodeId } = connector;
		if (carriedNodeIds.has(sourceNodeId) && carriedNodeIds.has(targetNodeId)) continue;
		next = withConnectorReattached(next, fresh(connector.id), from, connector);
	}
	const owned = (copy: EditableElement) =>
		copy.type === "text" && labelOwner(next, copy) !== undefined;
	return {
		canvas: next,
		ids: copies.filter((copy) => !owned(copy)).map(({ id }) => id),
		leftOut: loose.size,
	};
}
