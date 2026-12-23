import { contentBox } from "../scene/hit-test";
import type { Box, DrawingScene } from "../scene/scene-elements";
import type { Camera, Position, Viewport } from "./editor-model";

const MINIMUM_ZOOM = 0.02;
const MAXIMUM_ZOOM = 30;
const LARGEST_FITTED_VIEW = 2;

export interface FitMargin {
	readonly bottom: number;
	readonly side: number;
	readonly top: number;
}

/** Room for the controls that float over the canvas. */
const FIT_MARGINS = {
	bare: { bottom: 16, side: 16, top: 16 },
	editing: { bottom: 76, side: 28, top: 76 },
	tools: { bottom: 76, side: 16, top: 76 },
	viewing: { bottom: 68, side: 16, top: 16 },
} as const satisfies Record<string, FitMargin>;

/** Matches the container query in canvas.css that lifts the selection bar above the other controls. */
const LIFTED_BAR_WIDTH = 720;
const LIFTED_BAR_RISE = 60;

export function marginOf(
	props: { readonly isPlain: boolean; readonly isReadOnly: boolean },
	{ width }: Viewport,
): FitMargin {
	if (props.isReadOnly) return FIT_MARGINS[props.isPlain ? "bare" : "viewing"];
	const margin = FIT_MARGINS[props.isPlain ? "tools" : "editing"];
	return width > LIFTED_BAR_WIDTH ? margin : { ...margin, bottom: margin.bottom + LIFTED_BAR_RISE };
}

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

/** Shows the whole drawing. One nobody edits here may be enlarged to fill its frame. */
export function fitted(
	scene: DrawingScene,
	viewport: Viewport,
	props: { readonly isPlain: boolean; readonly isReadOnly: boolean },
): Camera {
	const { bottom, side, top } = marginOf(props, viewport);
	const box = contentBox(scene) ?? { x: 0, y: 0, width: 1, height: 1 };
	const width = Math.max(1, viewport.width - 2 * side);
	const height = Math.max(1, viewport.height - top - bottom);
	const most = props.isReadOnly ? LARGEST_FITTED_VIEW : 1;
	const zoom = clampZoom(Math.min(most, width / (box.width || 1), height / (box.height || 1)));
	return {
		x: box.x + box.width / 2 - (side + width / 2) / zoom,
		y: box.y + box.height / 2 - (top + height / 2) / zoom,
		zoom,
	};
}

/** A view part of the way from one to another; everything drawn moves in a straight line. */
export function between(from: Camera, to: Camera, progress: number): Camera {
	const part = (start: number, end: number) => start + (end - start) * progress;
	const zoom = part(from.zoom, to.zoom);
	return {
		x: part(from.x * from.zoom, to.x * to.zoom) / zoom,
		y: part(from.y * from.zoom, to.y * to.zoom) / zoom,
		zoom,
	};
}

/** Pans just far enough to bring a box into view. */
export function revealed(
	camera: Camera,
	viewport: Viewport,
	box: Box,
	{ bottom, side, top }: FitMargin,
): Camera {
	const shift = (start: number, size: number, from: number, before: number, room: number) => {
		const low = from + before / camera.zoom;
		const high = from + room / camera.zoom;
		if (start < low) return start - low;
		return start + size > high ? Math.min(start - low, start + size - high) : 0;
	};
	return {
		...camera,
		x: camera.x + shift(box.x, box.width, camera.x, side, viewport.width - side),
		y: camera.y + shift(box.y, box.height, camera.y, top, viewport.height - bottom),
	};
}
