import type { CanvasSpec } from "@sketchi/drawing";

import { type Box, elementById, type ResizeEdges } from "../drawing/canvas-edits";
import { elementBox } from "../drawing/hit-test";
import type { Position } from "./workspace-model";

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
	| { readonly end: "source" | "target"; readonly id: string; readonly type: "end" }
	| { readonly edges: ResizeEdges; readonly id: string; readonly type: "edge" };

/** The handle under a point, when a single shape or connector is selected. */
export function gripAt(
	canvas: CanvasSpec,
	selection: readonly string[],
	point: Position,
	zoom: number,
	reach: number,
): Grip | undefined {
	const [id, ...others] = selection;
	const element = id === undefined ? undefined : elementById(canvas, id);
	if (!element || others.length > 0) return undefined;
	const isNear = (at: Position) => Math.hypot(at.x - point.x, at.y - point.y) <= reach;
	if (element.type === "node") {
		const handle = resizeHandles(elementBox(element), zoom).find(({ at }) => isNear(at));
		return handle && { edges: handle.edges, id: element.id, type: "edge" };
	}
	if (element.type !== "arrow") return undefined;
	const [start, end] = [element.points[0], element.points.at(-1)!];
	if (isNear(end)) return { end: "target", id: element.id, type: "end" };
	return isNear(start) ? { end: "source", id: element.id, type: "end" } : undefined;
}
