import type { Point } from "./drawn-element";
import { type HatchPattern, hatchStrokes } from "./hatch-fills";
import { cubicControls, flattenedPath, flattenedSpline, type PathSegment } from "./path-points";

/*
 * Ported from rough.js 4.6.4, the version Excalidraw draws with (MIT, Copyright (c) 2019 Preet
 * Shihn). Every random draw must stay in rough.js's order, or a seed gives a different sketch.
 */

export interface StrokeOp {
	readonly op: "curve" | "line" | "move";
	readonly data: readonly number[];
}

export type StrokeOps = readonly StrokeOp[];

export interface RoughOptions {
	readonly bowing: number;
	readonly curveFitting?: number;
	readonly hatchGap: number;
	readonly preserveVertices: boolean;
	readonly roughness: number;
	readonly seed: number;
	readonly singleStroke: boolean;
}

export interface RoughShape {
	readonly fill?: StrokeOps;
	readonly fillRule?: "evenodd";
	/** Lines drawn in the fill color with their own pen, for a fill that is not solid. */
	readonly hatch?: StrokeOps;
	readonly outline: StrokeOps;
}

export type RoughFill = HatchPattern | "none" | "solid";

const MAX_OFFSET = 2;
const CURVE_STEPS = 9;
const FILL_ROUGHNESS_GAIN = 0.8;

interface Pen extends RoughOptions {
	readonly random: () => number;
}

function pen(options: RoughOptions): Pen {
	let seed = options.seed;
	return {
		...options,
		random: () => {
			seed = Math.imul(48271, seed);
			return ((2 ** 31 - 1) & seed) / 2 ** 31;
		},
	};
}

const offsetBetween = (min: number, max: number, { random, roughness }: Pen, gain = 1) =>
	roughness * gain * (random() * (max - min) + min);

const offset = (reach: number, using: Pen, gain = 1) => offsetBetween(-reach, reach, using, gain);

function lengthGain(length: number): number {
	if (length < 200) return 1;
	return length > 500 ? 0.4 : -0.0016668 * length + 1.233334;
}

function strokeOnce([x1, y1]: Point, [x2, y2]: Point, using: Pen, overlay: boolean): StrokeOp[] {
	const lengthSquared = (x1 - x2) ** 2 + (y1 - y2) ** 2;
	const length = Math.sqrt(lengthSquared);
	const gain = lengthGain(length);
	const reach = MAX_OFFSET * MAX_OFFSET * 100 > lengthSquared ? length / 10 : MAX_OFFSET;
	const jitter = () => offset(overlay ? reach / 2 : reach, using, gain);
	const vertex = () => (using.preserveVertices ? 0 : jitter());
	const diverge = 0.2 + using.random() * 0.2;
	const bowX = offset((using.bowing * MAX_OFFSET * (y2 - y1)) / 200, using, gain);
	const bowY = offset((using.bowing * MAX_OFFSET * (x1 - x2)) / 200, using, gain);
	return [
		{ op: "move", data: [x1 + vertex(), y1 + vertex()] },
		{
			op: "curve",
			data: [
				bowX + x1 + (x2 - x1) * diverge + jitter(),
				bowY + y1 + (y2 - y1) * diverge + jitter(),
				bowX + x1 + 2 * (x2 - x1) * diverge + jitter(),
				bowY + y1 + 2 * (y2 - y1) * diverge + jitter(),
				x2 + vertex(),
				y2 + vertex(),
			],
		},
	];
}

function stroke(from: Point, to: Point, using: Pen): StrokeOp[] {
	const first = strokeOnce(from, to, using, false);
	return using.singleStroke ? first : [...first, ...strokeOnce(from, to, using, true)];
}

function strokesThrough(points: readonly Point[], closed: boolean, using: Pen): StrokeOp[] {
	const ops = points.slice(1).flatMap((point, index) => stroke(points[index]!, point, using));
	return closed && points.length > 2 ? [...ops, ...stroke(points.at(-1)!, points[0]!, using)] : ops;
}

function splineThrough(points: readonly Point[]): StrokeOp[] {
	const ops: StrokeOp[] = [{ op: "move", data: points[1]! }];
	for (let index = 1; index + 2 < points.length; index += 1) {
		const [before, from, to, after] = points.slice(index - 1, index + 3) as [
			Point,
			Point,
			Point,
			Point,
		];
		ops.push({
			op: "curve",
			data: [
				from[0] + (to[0] - before[0]) / 6,
				from[1] + (to[1] - before[1]) / 6,
				to[0] + (from[0] - after[0]) / 6,
				to[1] + (from[1] - after[1]) / 6,
				to[0],
				to[1],
			],
		});
	}
	return ops;
}

function looseSpline(points: readonly Point[], reach: number, using: Pen): StrokeOp[] {
	const loose = ([x, y]: Point): Point => [x + offset(reach, using), y + offset(reach, using)];
	return splineThrough([loose(points[0]!), ...points.map(loose), loose(points.at(-1)!)]);
}

function ellipsePoints(
	[cx, cy]: Point,
	[rx, ry]: Point,
	step: number,
	reach: number,
	overlap: number,
	using: Pen,
): Point[] {
	const at = (angle: number, scale = 1): Point => [
		offset(reach, using) + cx + scale * rx * Math.cos(angle),
		offset(reach, using) + cy + scale * ry * Math.sin(angle),
	];
	if (using.roughness === 0) {
		const exact = (angle: number): Point => [cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)];
		const fine = step / 4;
		const points = [exact(-fine)];
		for (let angle = 0; angle <= Math.PI * 2; angle += fine) points.push(exact(angle));
		return [...points, exact(0), exact(fine)];
	}
	const start = offset(0.5, using) - Math.PI / 2;
	const points = [at(start - step, 0.9)];
	for (let angle = start; angle < Math.PI * 2 + start - 0.01; angle += step) points.push(at(angle));
	return [
		...points,
		at(start + Math.PI * 2 + overlap * 0.5),
		at(start + overlap, 0.98),
		at(start + overlap * 0.5, 0.9),
	];
}

function pathStrokes(start: Point, segments: readonly PathSegment[], using: Pen): StrokeOp[] {
	const ops: StrokeOp[] = [];
	let from = start;
	for (const segment of segments) {
		const { to } = segment;
		if (segment.type === "line") {
			ops.push(...stroke(from, to, using));
			from = to;
			continue;
		}
		const [first, second] = cubicControls(from, segment);
		for (const reach of using.singleStroke ? [MAX_OFFSET] : [MAX_OFFSET, MAX_OFFSET + 0.3]) {
			const vertex = () => (using.preserveVertices ? 0 : offset(reach, using));
			const moves =
				reach === MAX_OFFSET || using.preserveVertices
					? from
					: [from[0] + offset(MAX_OFFSET, using), from[1] + offset(MAX_OFFSET, using)];
			const end = [to[0] + vertex(), to[1] + vertex()];
			ops.push(
				{ op: "move", data: moves },
				{
					op: "curve",
					data: [
						first[0] + offset(reach, using),
						first[1] + offset(reach, using),
						second[0] + offset(reach, using),
						second[1] + offset(reach, using),
						...end,
					],
				},
			);
		}
		from = to;
	}
	return ops;
}

const fillPen = (using: Pen): Pen => ({
	...using,
	roughness: using.roughness ? using.roughness + FILL_ROUGHNESS_GAIN : 0,
	singleStroke: true,
});

const hatched = (outline: readonly Point[], pattern: HatchPattern, using: Pen): StrokeOp[] =>
	hatchStrokes(outline, pattern, {
		gap: using.hatchGap,
		random: using.random,
		roughness: using.roughness,
		strokeLine: (from, to) => [
			...strokeOnce(from, to, using, false),
			...strokeOnce(from, to, using, true),
		],
	});

const asOneOutline = (ops: readonly StrokeOp[]) =>
	ops.filter(({ op }, index) => index === 0 || op !== "move");

function filledPolygon(points: readonly Point[], using: Pen): StrokeOp[] {
	return points.map(([x, y], index) => ({
		op: index === 0 ? "move" : "line",
		data: [x + offset(MAX_OFFSET, using), y + offset(MAX_OFFSET, using)],
	}));
}

export function roughLine(points: readonly Point[], options: RoughOptions): RoughShape {
	return { outline: strokesThrough(points, false, pen(options)) };
}

export function roughPolygon(
	points: readonly Point[],
	options: RoughOptions,
	fill: RoughFill,
): RoughShape {
	const using = pen(options);
	const outline = strokesThrough(points, true, using);
	if (fill === "none") return { outline };
	if (fill === "solid") return { fill: filledPolygon(points, using), fillRule: "evenodd", outline };
	return { hatch: hatched(points, fill, using), outline };
}

export function roughCurve(
	points: readonly Point[],
	options: RoughOptions,
	fill: RoughFill,
): RoughShape {
	const using = pen(options);
	const through = (drawing: Pen, again: Pen) => {
		const first = looseSpline(points, 1 + drawing.roughness * 0.2, drawing);
		return drawing.singleStroke
			? first
			: [...first, ...looseSpline(points, 1.5 * (1 + drawing.roughness * 0.22), again)];
	};
	const outline = through(using, pen({ ...options, seed: options.seed + 1 }));
	if (fill === "none" || points.length < 3) return { outline };
	if (fill === "solid")
		return {
			fill: asOneOutline(through(fillPen(using), using)),
			fillRule: "evenodd",
			outline,
		};
	const edge = flattenedSpline(points, (1 + using.roughness) / 2);
	return { hatch: hatched(edge, fill, using), outline };
}

export function roughEllipse(
	center: Point,
	[width, height]: Point,
	options: RoughOptions,
	fill: RoughFill,
): RoughShape {
	const using = pen(options);
	const spread = Math.sqrt(Math.PI * 2 * Math.sqrt(((width / 2) ** 2 + (height / 2) ** 2) / 2));
	const step =
		(Math.PI * 2) / Math.ceil(Math.max(CURVE_STEPS, (CURVE_STEPS / Math.sqrt(200)) * spread));
	const slack = 1 - (options.curveFitting ?? 0.95);
	const radii: Point = [
		width / 2 + offset((width / 2) * slack, using),
		height / 2 + offset((height / 2) * slack, using),
	];
	const draw = () => {
		const overlap = step * offsetBetween(0.1, offsetBetween(0.4, 1, using), using);
		const around = ellipsePoints(center, radii, step, 1, overlap, using);
		const first = splineThrough(around);
		const ops =
			using.singleStroke || using.roughness === 0
				? first
				: [...first, ...splineThrough(ellipsePoints(center, radii, step, 1.5, 0, using))];
		return { edge: around.slice(1, using.roughness === 0 ? -2 : -3), ops };
	};
	const { edge, ops: outline } = draw();
	if (fill === "none") return { outline };
	if (fill === "solid") return { fill: draw().ops, outline };
	return { hatch: hatched(edge, fill, using), outline };
}

export function roughPath(
	start: Point,
	segments: readonly PathSegment[],
	options: RoughOptions,
	fill: RoughFill,
): RoughShape {
	const using = pen(options);
	const outline = pathStrokes(start, segments, using);
	if (fill === "none") return { outline };
	if (fill === "solid")
		return { fill: asOneOutline(pathStrokes(start, segments, fillPen(using))), outline };
	const edge = flattenedPath(start, segments, (1 + using.roughness) / 2);
	return { hatch: hatched(edge, fill, using), outline };
}

const LETTER = { curve: "C", line: "L", move: "M" } as const;

export function pathData(ops: StrokeOps): string {
	return ops
		.map(({ data, op }) => `${LETTER[op]}${data.map((value) => +value.toFixed(2)).join(" ")}`)
		.join("");
}
