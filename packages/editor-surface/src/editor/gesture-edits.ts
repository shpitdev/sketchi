import {
	moveElements,
	moveLabel,
	NEW_SHAPE_SIZE,
	reframed,
	resizeElement,
} from "../scene/scene-edits";
import type { Box, DrawingScene } from "../scene/scene-elements";
import { Gesture, type Position } from "./editor-model";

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
export function withGesture(scene: DrawingScene, gesture: Gesture): DrawingScene {
	if ((!Gesture.is("Moving")(gesture) && !Gesture.is("Resizing")(gesture)) || !gesture.isMoved)
		return scene;
	const delta = {
		x: Math.round(gesture.to.x - gesture.from.x),
		y: Math.round(gesture.to.y - gesture.from.y),
	};
	if (delta.x === 0 && delta.y === 0) return scene;
	if (gesture._tag === "Resizing")
		return resizeElement(scene, gesture.id, gesture.edges, delta, gesture.isShiftHeld);
	if (gesture.labelId !== null) return moveLabel(scene, gesture.labelId, delta);
	const ids = new Set(gesture.ids);
	return reframed(moveElements(scene, ids, delta), ids);
}
