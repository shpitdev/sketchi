import type { CanvasSpec } from "@sketchi/drawing";

import { contentBox } from "../drawing/hit-test";
import type { Camera, Position, Viewport } from "./workspace-model";

const MINIMUM_ZOOM = 0.1;
const MAXIMUM_ZOOM = 4;
/** Room for the controls that float over the canvas. */
const FIT_MARGIN = { top: 76, side: 28, bottom: 68 } as const;

const clampZoom = (zoom: number) => Math.min(MAXIMUM_ZOOM, Math.max(MINIMUM_ZOOM, zoom));

export const toDrawing = (camera: Camera, viewport: Viewport, { x, y }: Position): Position => ({
	x: camera.x + (x - viewport.x) / camera.zoom,
	y: camera.y + (y - viewport.y) / camera.zoom,
});

/** Zooms while the drawing point under `at` stays under it. */
export function zoomed(camera: Camera, viewport: Viewport, at: Position, factor: number): Camera {
	const zoom = clampZoom(camera.zoom * factor);
	const held = toDrawing(camera, viewport, at);
	return {
		x: held.x - (at.x - viewport.x) / zoom,
		y: held.y - (at.y - viewport.y) / zoom,
		zoom,
	};
}

export const middleOf = (viewport: Viewport): Position => ({
	x: viewport.x + viewport.width / 2,
	y: viewport.y + viewport.height / 2,
});

export function fitted(canvas: CanvasSpec, viewport: Viewport): Camera {
	const box = contentBox(canvas) ?? { x: 0, y: 0, width: 1, height: 1 };
	const width = Math.max(1, viewport.width - 2 * FIT_MARGIN.side);
	const height = Math.max(1, viewport.height - FIT_MARGIN.top - FIT_MARGIN.bottom);
	const zoom = clampZoom(Math.min(1, width / (box.width || 1), height / (box.height || 1)));
	return {
		x: box.x + box.width / 2 - (FIT_MARGIN.side + width / 2) / zoom,
		y: box.y + box.height / 2 - (FIT_MARGIN.top + height / 2) / zoom,
		zoom,
	};
}

/** Pans just far enough to bring a box into view. */
export function revealed(
	camera: Camera,
	viewport: Viewport,
	box: { readonly height: number; readonly width: number; readonly x: number; readonly y: number },
): Camera {
	const shift = (start: number, size: number, from: number, before: number, room: number) => {
		const low = from + before / camera.zoom;
		const high = from + room / camera.zoom;
		if (start < low) return start - low;
		return start + size > high ? Math.min(start - low, start + size - high) : 0;
	};
	const { bottom, side, top } = FIT_MARGIN;
	return {
		...camera,
		x: camera.x + shift(box.x, box.width, camera.x, side, viewport.width - side),
		y: camera.y + shift(box.y, box.height, camera.y, top, viewport.height - bottom),
	};
}
