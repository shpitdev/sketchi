import type { CanvasPoint } from "@sketchi/drawing";

import type { Box } from "./scene-elements";

/** How deep a line comes into a shape before it reads as running through it. */
const CUT_DEPTH = 1;

export interface OutlinedBox extends Box {
	readonly outline: string;
}

/** Whether a straight run comes inside a shape's own outline, not just the box around it. */
function runEnters(from: CanvasPoint, to: CanvasPoint, shape: OutlinedBox): boolean {
	const { height, outline, width, x, y } = shape;
	if (
		Math.max(from.x, to.x) <= x ||
		Math.min(from.x, to.x) >= x + width ||
		Math.max(from.y, to.y) <= y ||
		Math.min(from.y, to.y) >= y + height
	)
		return false;
	const [halfWidth, halfHeight] = [width / 2 - CUT_DEPTH, height / 2 - CUT_DEPTH];
	if (halfWidth <= 0 || halfHeight <= 0) return false;
	const across = (from.x - x - width / 2) / halfWidth;
	const down = (from.y - y - height / 2) / halfHeight;
	const [dx, dy] = [(to.x - from.x) / halfWidth, (to.y - from.y) / halfHeight];
	const reach = (share: number) => {
		const [a, b] = [Math.abs(across + dx * share), Math.abs(down + dy * share)];
		if (outline === "ellipse") return Math.hypot(a, b);
		return outline === "diamond" ? a + b : Math.max(a, b);
	};
	// Each outline is convex, so a run is deepest at an end, level with a middle, on a diagonal or,
	// for an ellipse, at its foot from the centre.
	const deepest = [
		0,
		1,
		-across / dx,
		-down / dy,
		(down - across) / (dx - dy),
		-(down + across) / (dx + dy),
		-(across * dx + down * dy) / (dx * dx + dy * dy),
	];
	return deepest.some((share) => share >= 0 && share <= 1 && reach(share) < 1);
}

/** Whether a box comes inside a shape's own outline: each is deepest at its point nearest the middle. */
export function entersOutline(box: Box, { height, outline, width, x, y }: OutlinedBox): boolean {
	const [middleX, middleY] = [x + width / 2, y + height / 2];
	const across = Math.max(box.x - middleX, middleX - box.x - box.width, 0) / (width / 2);
	const down = Math.max(box.y - middleY, middleY - box.y - box.height, 0) / (height / 2);
	if (outline === "ellipse") return Math.hypot(across, down) < 1;
	return outline === "diamond" ? across + down < 1 : Math.max(across, down) < 1;
}

export const runsThrough = (route: readonly CanvasPoint[], shape: OutlinedBox): boolean =>
	route.slice(1).some((to, index) => runEnters(route[index]!, to, shape));

export const holds = (outer: Box, inner: Box) =>
	outer.x <= inner.x &&
	outer.y <= inner.y &&
	outer.x + outer.width >= inner.x + inner.width &&
	outer.y + outer.height >= inner.y + inner.height;

/** The shapes a line between these ends can go round: not a panel an end stands on, nor its own rows. */
export const avoidable = <Shape extends Box>(shapes: readonly Shape[], ends: readonly Box[]) =>
	shapes.filter((shape) => !ends.some((end) => holds(shape, end) || holds(end, shape)));
