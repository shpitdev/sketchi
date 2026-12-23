import { canResize, type ResizeEdges } from "../scene/scene-edits";
import {
	type ArrowEnd,
	type Box,
	boxOf,
	type DrawingScene,
	elementById,
	isArrow,
	routeOf,
} from "../scene/scene-elements";
import type { Position } from "./editor-model";

export const SELECTION_GAP = 6;
const ROOM_FOR_SIDE_HANDLES = 56;

export interface ResizeHandle {
	readonly at: Position;
	readonly edges: ResizeEdges;
}

export function resizeHandles(box: Box, zoom: number): ResizeHandle[] {
	const gap = SELECTION_GAP / zoom;
	const across = { "-1": box.x - gap, "0": box.x + box.width / 2, "1": box.x + box.width + gap };
	const down = { "-1": box.y - gap, "0": box.y + box.height / 2, "1": box.y + box.height + gap };
	const sides = [-1, 0, 1] as const;
	const hasRoom = (length: number) => length * zoom >= ROOM_FOR_SIDE_HANDLES;
	return sides.flatMap((x) =>
		sides.flatMap((y) => {
			const isShown =
				(x !== 0 || y !== 0) && (x !== 0 || hasRoom(box.width)) && (y !== 0 || hasRoom(box.height));
			return isShown ? [{ at: { x: across[`${x}`], y: down[`${y}`] }, edges: { x, y } }] : [];
		}),
	);
}

export type Grip =
	| { readonly end: ArrowEnd; readonly id: string; readonly type: "end" }
	| { readonly edges: ResizeEdges; readonly id: string; readonly type: "edge" };

/** The handle under a point, when a single shape or connector is selected. */
export function gripAt(
	scene: DrawingScene,
	selection: readonly string[],
	point: Position,
	zoom: number,
	reach: number,
): Grip | undefined {
	const [id, ...others] = selection;
	const element = id === undefined ? undefined : elementById(scene, id);
	if (!element || others.length > 0) return undefined;
	const isNear = (at: Position) => Math.hypot(at.x - point.x, at.y - point.y) <= reach;
	if (canResize(element)) {
		const handle = resizeHandles(boxOf(element), zoom).find(({ at }) => isNear(at));
		return handle && { edges: handle.edges, id: element.id, type: "edge" };
	}
	if (!isArrow(element)) return undefined;
	const route = routeOf(element);
	const [start, end] = [route[0], route.at(-1)];
	if (end && isNear(end)) return { end: "end", id: element.id, type: "end" };
	return start && isNear(start) ? { end: "start", id: element.id, type: "end" } : undefined;
}
