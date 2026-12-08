import { type CanvasPoint as ScenePoint } from "@sketchi/drawing";
import { type Measured } from "../../measure-text";
import { type QuadrantKey } from "../document";

/** A dot's diameter, its surface ring included. */
export const QUADRANT_DOT_SIZE = 12;

export interface QuadrantBox {
	readonly left: number;
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
}

export function boxAt(left: number, top: number, size: Measured): QuadrantBox {
	return { left, top, right: left + size.width, bottom: top + size.height };
}

export function overlaps(a: QuadrantBox, b: QuadrantBox, gap = 0): boolean {
	return (
		a.left < b.right + gap &&
		b.left < a.right + gap &&
		a.top < b.bottom + gap &&
		b.top < a.bottom + gap
	);
}

export function inside(outer: QuadrantBox, inner: QuadrantBox): boolean {
	return (
		inner.left >= outer.left &&
		inner.top >= outer.top &&
		inner.right <= outer.right &&
		inner.bottom <= outer.bottom
	);
}

/** Whether a segment passes through a box, by Liang–Barsky clipping. */
export function quadrantSegmentHitsBox(
	from: ScenePoint,
	to: ScenePoint,
	box: QuadrantBox,
): boolean {
	if (
		Math.max(from.x, to.x) < box.left ||
		Math.min(from.x, to.x) > box.right ||
		Math.max(from.y, to.y) < box.top ||
		Math.min(from.y, to.y) > box.bottom
	)
		return false;
	let low = 0;
	let high = 1;
	const dx = to.x - from.x;
	const dy = to.y - from.y;
	for (const [p, q] of [
		[-dx, from.x - box.left],
		[dx, box.right - from.x],
		[-dy, from.y - box.top],
		[dy, box.bottom - from.y],
	] as const) {
		if (p === 0) {
			if (q < 0) return false;
			continue;
		}
		const t = q / p;
		if (p < 0) low = Math.max(low, t);
		else high = Math.min(high, t);
		if (low > high) return false;
	}
	return high - low > 1e-9;
}

export function quadrantSegmentsCross(
	a: ScenePoint,
	b: ScenePoint,
	c: ScenePoint,
	d: ScenePoint,
): boolean {
	const orient = (p: ScenePoint, q: ScenePoint, r: ScenePoint) =>
		(q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
	return orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0;
}

/** Each quadrant's box within a plot of this size, its origin at the plot's top-left. */
export function quadrantBoxes(size: number): Record<QuadrantKey, QuadrantBox> {
	const half = size / 2;
	return {
		topLeft: { left: 0, top: 0, right: half, bottom: half },
		topRight: { left: half, top: 0, right: size, bottom: half },
		bottomLeft: { left: 0, top: half, right: half, bottom: size },
		bottomRight: { left: half, top: half, right: size, bottom: size },
	};
}

/** Where a point sits in a plot of this size. */
export function quadrantPointPosition(
	point: { readonly x: number; readonly y: number },
	plot: QuadrantBox,
): ScenePoint {
	const size = plot.right - plot.left;
	return { x: plot.left + point.x * size, y: plot.top + (1 - point.y) * size };
}

/** Dots closer than this, rim to rim, read as one clump. */
const CLUMP_GAP = 6;

/**
 * Each dot's clump: dots chained rim to rim within a few pixels, which a reader
 * cannot tell apart. A leader may leave its clump across its neighbors' dots,
 * but crosses no other dot.
 */
export function quadrantDotClumps(
	centers: readonly ScenePoint[],
	gap: number = CLUMP_GAP,
): number[] {
	const parent = centers.map((_, index) => index);
	const find = (index: number): number => {
		while (parent[index] !== index) index = parent[index] = parent[parent[index]!]!;
		return index;
	};
	for (let first = 0; first < centers.length; first += 1)
		for (let second = first + 1; second < centers.length; second += 1) {
			const a = centers[first]!;
			const b = centers[second]!;
			if (Math.hypot(a.x - b.x, a.y - b.y) <= QUADRANT_DOT_SIZE + gap)
				parent[find(second)] = find(first);
		}
	return centers.map((_, index) => find(index));
}

export function dotBox(center: ScenePoint): QuadrantBox {
	const half = QUADRANT_DOT_SIZE / 2;
	return {
		left: center.x - half,
		top: center.y - half,
		right: center.x + half,
		bottom: center.y + half,
	};
}

/** How far a point lies from a box; 0 inside it. */
export function quadrantBoxDistance(box: QuadrantBox, point: ScenePoint): number {
	const dx = Math.max(box.left - point.x, 0, point.x - box.right);
	const dy = Math.max(box.top - point.y, 0, point.y - box.bottom);
	return Math.hypot(dx, dy);
}

/** The point on a box's outline nearest a point outside it. */
export function nearestOnBox(box: QuadrantBox, point: ScenePoint): ScenePoint {
	return {
		x: Math.min(box.right, Math.max(box.left, point.x)),
		y: Math.min(box.bottom, Math.max(box.top, point.y)),
	};
}

function pointSegmentDistance(point: ScenePoint, from: ScenePoint, to: ScenePoint): number {
	const dx = to.x - from.x;
	const dy = to.y - from.y;
	const t = Math.max(
		0,
		Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / (dx * dx + dy * dy || 1)),
	);
	return Math.hypot(point.x - from.x - t * dx, point.y - from.y - t * dy);
}

/** The shortest distance between two segments. */
export function segmentDistance(
	a: ScenePoint,
	b: ScenePoint,
	c: ScenePoint,
	d: ScenePoint,
): number {
	if (quadrantSegmentsCross(a, b, c, d)) return 0;
	return Math.min(
		pointSegmentDistance(a, c, d),
		pointSegmentDistance(b, c, d),
		pointSegmentDistance(c, a, b),
		pointSegmentDistance(d, a, b),
	);
}
