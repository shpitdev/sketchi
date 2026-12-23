import { type CanvasPoint, wrappedLabelWidth } from "@sketchi/drawing";

import { type Box, elementById, labelOf, labelOwner } from "./canvas-edits";
import type { EditableCanvas, EditableElement, EditableText } from "./editable-canvas";

function textBox(text: EditableText): Box {
	const width = wrappedLabelWidth(text.text, text.fontSize, text.maxWidth ?? 160);
	const height = text.text.split("\n").length * text.fontSize * (text.lineHeight ?? 1.35);
	return { x: text.x - width / 2, y: text.y - height / 2, width, height };
}

export function unionOf(boxes: readonly Box[]): Box | undefined {
	if (boxes.length === 0) return undefined;
	const x = Math.min(...boxes.map((box) => box.x));
	const y = Math.min(...boxes.map((box) => box.y));
	return {
		x,
		y,
		width: Math.max(...boxes.map((box) => box.x + box.width)) - x,
		height: Math.max(...boxes.map((box) => box.y + box.height)) - y,
	};
}

export function elementBox(element: EditableElement): Box {
	if (element.type === "text") return textBox(element);
	if (element.type !== "arrow" && element.type !== "line") return element;
	return unionOf(element.points.map(({ x, y }) => ({ x, y, width: 0, height: 0 })))!;
}

export const contentBox = (canvas: EditableCanvas) => unionOf(canvas.elements.map(elementBox));

const contains = (box: Box, { x, y }: CanvasPoint, reach = 0) =>
	x >= box.x - reach &&
	x <= box.x + box.width + reach &&
	y >= box.y - reach &&
	y <= box.y + box.height + reach;

const encloses = (outer: Box, inner: Box) =>
	contains(outer, inner) &&
	contains(outer, { x: inner.x + inner.width, y: inner.y + inner.height });

function distanceToRoute(points: readonly CanvasPoint[], { x, y }: CanvasPoint): number {
	return Math.min(
		...points.slice(1).map((to, index) => {
			const from = points[index]!;
			const [dx, dy] = [to.x - from.x, to.y - from.y];
			const share = ((x - from.x) * dx + (y - from.y) * dy) / (dx * dx + dy * dy || 1);
			const along = Math.min(1, Math.max(0, share));
			return Math.hypot(x - from.x - dx * along, y - from.y - dy * along);
		}),
	);
}

/** Elements a person can select, front to back; labels belong to what they name. */
export function selectable(canvas: EditableCanvas): EditableElement[] {
	const order = new Map(canvas.zOrder.map((id, index) => [id, index]));
	return canvas.elements
		.filter((element) => element.type !== "text" || labelOwner(canvas, element) === undefined)
		.toSorted((a, b) => (order.get(b.id) ?? 0) - (order.get(a.id) ?? 0));
}

/** What pointing, sweeping and Select all reach: Excalidraw also leaves locked backdrops alone. */
export const reachable = (canvas: EditableCanvas): EditableElement[] =>
	selectable(canvas).filter(({ locked }) => locked !== true);

export function nodeAt(canvas: EditableCanvas, point: CanvasPoint, reach = 0): string | undefined {
	return reachable(canvas).find(
		(element) => element.type === "node" && contains(element, point, reach),
	)?.id;
}

export interface Hit {
	readonly id: string;
	readonly labelId?: string;
}

export function hitAt(canvas: EditableCanvas, point: CanvasPoint, reach: number): Hit | undefined {
	const elements = reachable(canvas);
	const solid = elements.find(
		(element) =>
			(element.type === "node" || element.type === "text" || element.type === "icon") &&
			contains(elementBox(element), point),
	);
	if (solid) return { id: solid.id };
	const linear = elements.filter(({ type }) => type === "arrow" || type === "line");
	for (const { id } of linear) {
		const label = labelOf(canvas, id);
		if (label && contains(textBox(label), point, reach / 2)) return { id, labelId: label.id };
	}
	const near = linear
		.map((element) => ({
			id: element.id,
			gap: "points" in element ? distanceToRoute(element.points ?? [], point) : Infinity,
		}))
		.filter(({ gap }) => gap <= reach)
		.toSorted((a, b) => a.gap - b.gap)[0];
	if (near) return { id: near.id };
	const frame = elements.find((element) => element.type === "frame" && contains(element, point));
	return frame && { id: frame.id };
}

export const enclosedBy = (canvas: EditableCanvas, box: Box): string[] =>
	reachable(canvas)
		.filter((element) => encloses(box, elementBox(element)))
		.map(({ id }) => id);

/** Everything in the element's outermost group, or the element alone. */
export function groupOf(canvas: EditableCanvas, id: string): string[] {
	const group = elementById(canvas, id)?.groupIds?.at(-1);
	if (group === undefined) return [id];
	return selectable(canvas)
		.filter((element) => element.groupIds?.includes(group))
		.map((element) => element.id);
}
