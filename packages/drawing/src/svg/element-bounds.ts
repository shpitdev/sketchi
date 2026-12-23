import type { DrawnElement, Point } from "./drawn-element";
import { linearOutline } from "./element-strokes";
import { type Bezier, splineBeziers } from "./path-points";
import type { StrokeOps } from "./rough-strokes";

export interface Bounds {
	readonly bottom: number;
	readonly left: number;
	readonly right: number;
	readonly top: number;
}

export function boundsOf(points: readonly Point[]): Bounds {
	let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
	for (const [x, y] of points) {
		left = Math.min(left, x);
		right = Math.max(right, x);
		top = Math.min(top, y);
		bottom = Math.max(bottom, y);
	}
	return { bottom, left, right, top };
}

function turnedAround([x, y]: Point, [cx, cy]: Point, angle: number): Point {
	const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
	return [(x - cx) * cos - (y - cy) * sin + cx, (x - cx) * sin + (y - cy) * cos + cy];
}

/** The point an element turns around, in the element's own coordinates. */
export function turningPoint({
	height,
	points,
	width,
}: Pick<DrawnElement, "height" | "points" | "width">): Point {
	if (!points) return [width / 2, height / 2];
	const { bottom, left, right, top } = boundsOf(points);
	return [(left + right) / 2, (top + bottom) / 2];
}

const alongCurve = ([start, first, second, end]: Bezier, share: number): Point => {
	const rest = 1 - share;
	const at = (axis: 0 | 1) =>
		rest ** 3 * start[axis] +
		3 * rest ** 2 * share * first[axis] +
		3 * rest * share ** 2 * second[axis] +
		share ** 3 * end[axis];
	return [at(0), at(1)];
};

/** Where a cubic curve can reach farthest: its ends and where either axis turns back. */
function extremes(curve: Bezier): Point[] {
	const [start, first, second, end] = curve;
	const shares = ([0, 1] as const).flatMap((axis) => {
		const a = end[axis] - 3 * second[axis] + 3 * first[axis] - start[axis];
		const b = 2 * (second[axis] - 2 * first[axis] + start[axis]);
		const c = first[axis] - start[axis];
		if (Math.abs(a) < 1e-12) return b === 0 ? [] : [-c / b];
		const root = Math.sqrt(b * b - 4 * a * c);
		return [(-b + root) / (2 * a), (-b - root) / (2 * a)];
	});
	return [
		start,
		end,
		...shares.filter((share) => share > 0 && share < 1).map((share) => alongCurve(curve, share)),
	];
}

function curvesOf(strokes: StrokeOps): Bezier[] {
	let from: Point = [0, 0];
	return strokes.flatMap(({ data, op }): Bezier[] => {
		const before = from;
		from = data.slice(-2) as unknown as Point;
		if (op !== "curve") return [];
		const [ax, ay, bx, by] = data as readonly [number, number, number, number];
		return [[before, [ax, ay], [bx, by], from]];
	});
}

/** What an element covers in the scene, turned as it is drawn. */
export function elementBounds(element: DrawnElement): Bounds {
	const { angle = 0, height, points, type, width, x, y } = element;
	const center = turningPoint(element);
	const placed = (local: readonly Point[]): Bounds => {
		const { bottom, left, right, top } = boundsOf(
			local.map((point) => turnedAround(point, center, angle)),
		);
		return { bottom: bottom + y, left: left + x, right: right + x, top: top + y };
	};
	if (points && (type === "freedraw" || points.length < 2)) return placed(points);
	if (points) {
		const curves = curvesOf(linearOutline(element, points));
		const turned = curves.map(
			(curve) => curve.map((point) => turnedAround(point, center, angle)) as unknown as Bezier,
		);
		const { bottom, left, right, top } = boundsOf(turned.flatMap(extremes));
		return { bottom: bottom + y, left: left + x, right: right + x, top: top + y };
	}
	const [cx, cy] = center;
	if (type === "diamond")
		return placed([
			[cx, 0],
			[width, cy],
			[cx, height],
			[0, cy],
		]);
	if (type === "ellipse") {
		const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
		const reachX = Math.hypot(cx * cos, cy * sin);
		const reachY = Math.hypot(cy * cos, cx * sin);
		return {
			bottom: y + cy + reachY,
			left: x + cx - reachX,
			right: x + cx + reachX,
			top: y + cy - reachY,
		};
	}
	return placed([
		[0, 0],
		[width, 0],
		[width, height],
		[0, height],
	]);
}

function curveMiddle(curve: Bezier): Point {
	const steps = 20;
	const points = Array.from({ length: steps + 1 }, (_, step) => alongCurve(curve, step / steps));
	const lengths = points
		.slice(1)
		.map((point, index) => Math.hypot(point[0] - points[index]![0], point[1] - points[index]![1]));
	const half = lengths.reduce((total, length) => total + length, 0) / 2;
	let walked = 0;
	for (const [index, length] of lengths.entries()) {
		if (walked + length >= half && length > 0)
			return alongCurve(curve, (index + (half - walked) / length) / steps);
		walked += length;
	}
	return curve[3];
}

type Line = Pick<DrawnElement, "angle" | "height" | "points" | "roundness" | "width" | "x" | "y">;

const isCurved = ({ points = [], roundness }: Line) => points.length > 2 && roundness !== null;

function placedOn(line: Line, local: Point): Point {
	const [x, y] = turnedAround(local, turningPoint(line), line.angle ?? 0);
	return [x + line.x, y + line.y];
}

/** The corners of a line in the scene, as it is drawn: a curve becomes short straight pieces. */
export function linePath(line: Line): readonly Point[] {
	const steps = 20;
	const corners = line.points ?? [];
	const points = isCurved(line)
		? splineBeziers(corners).flatMap((curve) =>
				Array.from({ length: steps + 1 }, (_, step) => alongCurve(curve, step / steps)),
			)
		: corners;
	return points.map((point) => placedOn(line, point));
}

const pieceLengths = (path: readonly Point[]) =>
	path
		.slice(1)
		.map((point, index) => Math.hypot(point[0] - path[index]![0], point[1] - path[index]![1]));

/** The points these shares of the way along a path, in one walk: the shares must be ascending. */
export function pointsAlong(path: readonly Point[], shares: readonly number[]): Point[] {
	const lengths = pieceLengths(path);
	const total = lengths.reduce((sum, length) => sum + length, 0);
	let [index, walked] = [0, 0];
	return shares.map((share) => {
		const wanted = total * share;
		while (index < lengths.length - 1 && walked + lengths[index]! < wanted) {
			walked += lengths[index]!;
			index += 1;
		}
		const [from, to, length] = [path[index]!, path[index + 1], lengths[index]];
		if (!to || !length) return from;
		const part = Math.min(1, (wanted - walked) / length);
		return [from[0] + (to[0] - from[0]) * part, from[1] + (to[1] - from[1]) * part];
	});
}

/** How far along a path, as a share of it, its nearest point to this one is. */
export function shareNearest(path: readonly Point[], [x, y]: Point): number {
	let [walked, nearest, reached] = [0, Infinity, 0];
	for (const [index, length] of pieceLengths(path).entries()) {
		if (length === 0) continue;
		const [from, to] = [path[index]!, path[index + 1]!];
		const [dx, dy] = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
		const along = Math.min(length, Math.max(0, (x - from[0]) * dx + (y - from[1]) * dy));
		const gap = Math.hypot(from[0] + dx * along - x, from[1] + dy * along - y);
		if (gap < nearest) [nearest, reached] = [gap, walked + along];
		walked += length;
	}
	return walked === 0 ? 0 : reached / walked;
}

/**
 * Excalidraw centers a line's label at its `labelPosition` along the line. A label without one goes
 * on the line's middle point, or on the middle of its middle segment.
 */
export function lineLabelCenter(line: Line, labelPosition?: number | null): Point {
	if (typeof labelPosition === "number")
		return pointsAlong(linePath(line), [Math.min(1, Math.max(0, labelPosition))])[0]!;
	const points = line.points ?? [];
	const middle = Math.floor(points.length / 2);
	const local = (): Point => {
		if (points.length % 2 === 1) return points[middle]!;
		const [from, to] = [points[middle - 1]!, points[middle]!];
		if (isCurved(line)) return curveMiddle(splineBeziers(points)[middle - 1]!);
		return [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
	};
	return placedOn(line, local());
}
