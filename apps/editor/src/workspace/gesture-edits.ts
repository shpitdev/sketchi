import {
	type Box,
	moveElements,
	moveLabel,
	NEW_SHAPE_SIZE,
	reframed,
	resizeNode,
} from "../drawing/canvas-edits";
import type { EditableCanvas } from "../drawing/editable-canvas";
import { Gesture, type Position } from "./workspace-model";

const LEAST_DRAWN_SIDE = 24;

export const spanBetween = (from: Position, to: Position): Box => ({
	x: Math.min(from.x, to.x),
	y: Math.min(from.y, to.y),
	width: Math.abs(to.x - from.x),
	height: Math.abs(to.y - from.y),
});

/** Where a new shape goes: the box dragged out, or a standard one centred on a click. */
export function placedBox(from: Position, to: Position): Box {
	const drawn = spanBetween(from, to);
	const box =
		drawn.width < LEAST_DRAWN_SIDE || drawn.height < LEAST_DRAWN_SIDE
			? {
					...NEW_SHAPE_SIZE,
					x: from.x - NEW_SHAPE_SIZE.width / 2,
					y: from.y - NEW_SHAPE_SIZE.height / 2,
				}
			: drawn;
	return {
		x: Math.round(box.x),
		y: Math.round(box.y),
		width: Math.round(box.width),
		height: Math.round(box.height),
	};
}

/** The drawing as it looks mid-drag, and as it is kept when the drag ends. */
export function withGesture(canvas: EditableCanvas, gesture: Gesture): EditableCanvas {
	if ((!Gesture.is("Moving")(gesture) && !Gesture.is("Resizing")(gesture)) || !gesture.isMoved)
		return canvas;
	const delta = {
		x: Math.round(gesture.to.x - gesture.from.x),
		y: Math.round(gesture.to.y - gesture.from.y),
	};
	if (delta.x === 0 && delta.y === 0) return canvas;
	if (gesture._tag === "Resizing")
		return resizeNode(canvas, gesture.id, gesture.edges, delta, gesture.keepsRatio);
	if (gesture.labelId !== null) return moveLabel(canvas, gesture.labelId, delta);
	const ids = new Set(gesture.ids);
	return reframed(moveElements(canvas, ids, delta), ids);
}
