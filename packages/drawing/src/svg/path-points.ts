import type { Point } from "./drawn-element";

/* Ported from points-on-curve 0.2.0 and points-on-path 0.2.1 (MIT, Copyright (c) 2020 Preet Shihn). */

export type PathSegment =
	| { readonly to: Point; readonly type: "line" }
	| { readonly control: Point; readonly to: Point; readonly type: "quadratic" }
	| { readonly controls: readonly [Point, Point]; readonly to: Point; readonly type: "cubic" };

export type Bezier = readonly [Point, Point, Point, Point];

const between = ([ax, ay]: Point, [bx, by]: Point, share: number): Point => [
	ax + (bx - ax) * share,
	ay + (by - ay) * share,
];

const distance = ([ax, ay]: Point, [bx, by]: Point) => Math.hypot(ax - bx, ay - by);

export function cubicControls(
	from: Point,
	segment: Exclude<PathSegment, { readonly type: "line" }>,
): readonly [Point, Point] {
	if (segment.type === "cubic") return segment.controls;
	return [between(from, segment.control, 2 / 3), between(segment.to, segment.control, 2 / 3)];
}

function bend([start, first, second, end]: Bezier): number {
	const along = (axis: 0 | 1) =>
		Math.max(
			(3 * first[axis] - 2 * start[axis] - end[axis]) ** 2,
			(3 * second[axis] - 2 * end[axis] - start[axis]) ** 2,
		);
	return along(0) + along(1);
}

function addBezierPoints(curve: Bezier, tolerance: number, points: Point[]): void {
	const [start, first, second, end] = curve;
	if (bend(curve) < tolerance) {
		const last = points.at(-1);
		if (!last || distance(last, start) > 1) points.push(start);
		points.push(end);
		return;
	}
	const [a, b, c] = [
		between(start, first, 0.5),
		between(first, second, 0.5),
		between(second, end, 0.5),
	];
	const [ab, bc] = [between(a, b, 0.5), between(b, c, 0.5)];
	const middle = between(ab, bc, 0.5);
	addBezierPoints([start, a, ab, middle], tolerance, points);
	addBezierPoints([middle, bc, c, end], tolerance, points);
}

function distanceToSegment(point: Point, from: Point, to: Point): number {
	const lengthSquared = distance(from, to) ** 2;
	if (lengthSquared === 0) return distance(point, from);
	const share =
		((point[0] - from[0]) * (to[0] - from[0]) + (point[1] - from[1]) * (to[1] - from[1])) /
		lengthSquared;
	return distance(point, between(from, to, Math.max(0, Math.min(1, share))));
}

/** Ramer-Douglas-Peucker. */
export function simplifiedPoints(points: readonly Point[], tolerance: number): Point[] {
	const kept: Point[] = [];
	const visit = (start: number, end: number): void => {
		let farthest = 0;
		let split = start + 1;
		for (let index = start + 1; index < end; index += 1) {
			const away = distanceToSegment(points[index]!, points[start]!, points[end]!);
			if (away > farthest) [farthest, split] = [away, index];
		}
		if (farthest > tolerance) {
			visit(start, split);
			visit(split, end);
			return;
		}
		if (kept.length === 0) kept.push(points[start]!);
		kept.push(points[end]!);
	};
	visit(0, points.length - 1);
	return kept;
}

export function flattenedPath(
	start: Point,
	segments: readonly PathSegment[],
	tolerance: number,
): Point[] {
	const points: Point[] = [start];
	let from = start;
	let curve: Point[] = [];
	for (const segment of segments) {
		if (segment.type === "line") {
			points.push(...curve, segment.to);
			curve = [];
		} else addBezierPoints([from, ...cubicControls(from, segment), segment.to], 1, curve);
		from = segment.to;
	}
	return simplifiedPoints([...points, ...curve], tolerance);
}

/** The cubic curves of the spline rough.js draws through points, without its jitter. */
export function splineBeziers(points: readonly Point[]): Bezier[] {
	return points.slice(1).map((to, index): Bezier => {
		const from = points[index]!;
		const before = points[index - 1] ?? from;
		const after = points[index + 2] ?? to;
		return [
			from,
			[from[0] + (to[0] - before[0]) / 6, from[1] + (to[1] - before[1]) / 6],
			[to[0] + (from[0] - after[0]) / 6, to[1] + (from[1] - after[1]) / 6],
			to,
		];
	});
}

export function flattenedSpline(points: readonly Point[], tolerance: number): Point[] {
	const flattened: Point[] = [];
	const curves =
		points.length === 3
			? [[points[0]!, points[1]!, points[2]!, points[2]!] satisfies Bezier]
			: splineBeziers(points);
	for (const curve of curves) addBezierPoints(curve, 10, flattened);
	return simplifiedPoints(flattened, tolerance);
}
