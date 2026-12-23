import type { DrawnElement, Point } from "./drawn-element";
import { freehandOutline } from "./freehand-outline";
import { type PathSegment, simplifiedPoints } from "./path-points";
import {
	pathData,
	roughCurve,
	roughEllipse,
	type RoughFill,
	roughLine,
	type RoughOptions,
	roughPath,
	roughPolygon,
	type RoughShape,
	type StrokeOps,
} from "./rough-strokes";

/* Follows Excalidraw 0.18's element shapes, so a drawing looks the same in both editors. */

export interface PaintedPath {
	readonly d: string;
	readonly dash?: string;
	readonly fill: string;
	readonly fillRule?: "evenodd";
	readonly stroke: string;
	readonly strokeWidth: number;
}

const PROPORTIONAL_RADIUS = 0.25;
const ADAPTIVE_RADIUS = 32;
const ELBOW_RADIUS = 16;
const LOOP_DISTANCE = 8;
const FREEHAND_SIZE = 4.25;
const FREEHAND_SIMPLIFICATION = 0.75;

const isLinear = ({ type }: DrawnElement) => type === "arrow" || type === "line";

function sizeOf({ height, points, width }: DrawnElement): Point {
	if (!points) return [width, height];
	const span = (values: readonly number[]) => Math.max(...values) - Math.min(...values);
	return [span(points.map(([x]) => x)), span(points.map(([, y]) => y))];
}

function roughnessOf(element: DrawnElement): number {
	const size = sizeOf(element);
	const longest = Math.max(...size);
	const shortest = Math.min(...size);
	const roundable = ["rectangle", "diamond", "line"].includes(element.type);
	if (
		(shortest >= 20 && longest >= 50) ||
		(shortest >= 15 && element.roundness !== null && roundable) ||
		(isLinear(element) && longest >= 50)
	)
		return element.roughness;
	return Math.min(element.roughness / (longest < 10 ? 3 : 2), 2.5);
}

/** `#rgba` and `#rrggbbaa` with no alpha count as transparent too. */
export const isTransparent = (color: string) =>
	color === "transparent" || /^#(?:.{3}0|.{6}00)$/u.test(color);

function fillOf({ backgroundColor, fillStyle }: DrawnElement): RoughFill {
	if (isTransparent(backgroundColor)) return "none";
	return fillStyle === "cross-hatch" || fillStyle === "hachure" || fillStyle === "zigzag"
		? fillStyle
		: "solid";
}

const roughOptions = (element: DrawnElement, continuous = false): RoughOptions => ({
	bowing: 1,
	hatchGap: element.strokeWidth * 4,
	preserveVertices: continuous || element.roughness < 2,
	roughness: roughnessOf(element),
	seed: element.seed,
	singleStroke: element.strokeStyle !== "solid",
	...(element.type === "ellipse" ? { curveFitting: 1 } : {}),
});

export function cornerRadius(side: number, { roundness }: DrawnElement): number {
	if (roundness === null) return 0;
	if (roundness.type !== 3) return side * PROPORTIONAL_RADIUS;
	return Math.min(side * PROPORTIONAL_RADIUS, roundness.value ?? ADAPTIVE_RADIUS);
}

function dashOf({ strokeStyle, strokeWidth }: DrawnElement): { readonly dash?: string } {
	if (strokeStyle === "solid") return {};
	return { dash: strokeStyle === "dashed" ? `8 ${8 + strokeWidth}` : `1.5 ${6 + strokeWidth}` };
}

const line = (x: number, y: number): PathSegment => ({ type: "line", to: [x, y] });
const cubic = (corner: Point, to: Point): PathSegment => ({
	type: "cubic",
	controls: [corner, corner],
	to,
});
const quadratic = (control: Point, to: Point): PathSegment => ({ type: "quadratic", control, to });

function roundedRectangle(element: DrawnElement, fill: RoughFill): RoughShape {
	const { height, width } = element;
	const radius = cornerRadius(Math.min(width, height), element);
	return roughPath(
		[radius, 0],
		[
			line(width - radius, 0),
			quadratic([width, 0], [width, radius]),
			line(width, height - radius),
			quadratic([width, height], [width - radius, height]),
			line(radius, height),
			quadratic([0, height], [0, height - radius]),
			line(0, radius),
			quadratic([0, 0], [radius, 0]),
		],
		roughOptions(element, true),
		fill,
	);
}

function roundedDiamond(
	element: DrawnElement,
	[middleX, middleY]: Point,
	fill: RoughFill,
): RoughShape {
	const { height, width } = element;
	const across = cornerRadius(middleX, element);
	const down = cornerRadius(middleY, element);
	return roughPath(
		[middleX + across, down],
		[
			line(width - across, middleY - down),
			cubic([width, middleY], [width - across, middleY + down]),
			line(middleX + across, height - down),
			cubic([middleX, height], [middleX - across, height - down]),
			line(across, middleY + down),
			cubic([0, middleY], [across, middleY - down]),
			line(middleX - across, down),
			cubic([middleX, 0], [middleX + across, down]),
		],
		roughOptions(element, true),
		fill,
	);
}

function closedShape(element: DrawnElement): RoughShape {
	const { height, type, width } = element;
	const fill = fillOf(element);
	const options = roughOptions(element);
	if (type === "ellipse")
		return roughEllipse([width / 2, height / 2], [width, height], options, fill);
	if (type === "diamond") {
		const [middleX, middleY] = [Math.floor(width / 2) + 1, Math.floor(height / 2) + 1];
		if (element.roundness !== null) return roundedDiamond(element, [middleX, middleY], fill);
		return roughPolygon(
			[
				[middleX, 0],
				[width, middleY],
				[middleX, height],
				[0, middleY],
			],
			options,
			fill,
		);
	}
	if (element.roundness !== null) return roundedRectangle(element, fill);
	return roughPolygon(
		[
			[0, 0],
			[width, 0],
			[width, height],
			[0, height],
		],
		options,
		fill,
	);
}

function smoothOutline(outline: readonly Point[]): string {
	const pair = ([x, y]: Point) => `${+x.toFixed(2)} ${+y.toFixed(2)}`;
	const curves = outline.map((point, index) => {
		const next = outline[(index + 1) % outline.length]!;
		return `${pair(point)} ${pair([(point[0] + next[0]) / 2, (point[1] + next[1]) / 2])}`;
	});
	return outline[0] ? `M${pair(outline[0])}Q${curves.join(" ")}Z` : "";
}

const distance = ([ax, ay]: Point, [bx, by]: Point) => Math.hypot(ax - bx, ay - by);

function elbowPath(points: readonly Point[], options: RoughOptions): RoughShape {
	const segments = points.slice(1, -1).flatMap((point, index): PathSegment[] => {
		const [before, after] = [points[index]!, points[index + 2]!];
		const corner = Math.min(ELBOW_RADIUS, distance(point, before) / 2, distance(point, after) / 2);
		const toward = (end: Point): Point => {
			const length = distance(point, end) || 1;
			return [
				point[0] + ((end[0] - point[0]) / length) * corner,
				point[1] + ((end[1] - point[1]) / length) * corner,
			];
		};
		return [{ type: "line", to: toward(before) }, quadratic(point, toward(after))];
	});
	return roughPath(points[0]!, [...segments, line(...points.at(-1)!)], options, "none");
}

const isLoop = (points: readonly Point[]) =>
	points.length > 2 && distance(points[0]!, points.at(-1)!) <= LOOP_DISTANCE;

const linearFill = (element: DrawnElement, points: readonly Point[]): RoughFill =>
	element.type === "line" && isLoop(points) ? fillOf(element) : "none";

function linearShape(element: DrawnElement, points: readonly Point[]): RoughShape {
	if (element.elbowed) return elbowPath(points, roughOptions(element, true));
	const fill = linearFill(element, points);
	const options = roughOptions(element);
	if (element.roundness !== null) return roughCurve(points, options, fill);
	return fill === "none" ? roughLine(points, options) : roughPolygon(points, options, fill);
}

/** Excalidraw measures an elbow arrow by its square corners, not the rounded ones it paints. */
export function linearOutline(element: DrawnElement, points: readonly Point[]): StrokeOps {
	return linearShape({ ...element, elbowed: false }, points).outline;
}

function freehandStrokes(element: DrawnElement, points: readonly Point[]): PaintedPath[] {
	const outline = freehandOutline({
		points,
		pressures: element.simulatePressure === false ? element.pressures : undefined,
		size: element.strokeWidth * FREEHAND_SIZE,
	});
	const fill = isLoop(points) ? fillOf(element) : "none";
	const inside = roughCurve(
		simplifiedPoints(points, FREEHAND_SIMPLIFICATION),
		roughOptions(element),
		fill,
	);
	const ink = { d: smoothOutline(outline), stroke: "none", strokeWidth: 0 };
	return [
		...paintedFill(inside, element, element.backgroundColor),
		...(outline.length > 0 ? [{ ...ink, fill: element.strokeColor }] : []),
	];
}

function rotated([x, y]: Point, [cx, cy]: Point, degrees: number): Point {
	const angle = (degrees * Math.PI) / 180;
	const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
	return [(x - cx) * cos - (y - cy) * sin + cx, (x - cx) * sin + (y - cy) * cos + cy];
}

const HEAD_SIZE: Readonly<Record<string, number>> = {
	arrow: 25,
	crowfoot_many: 20,
	crowfoot_one: 20,
	crowfoot_one_or_many: 20,
	diamond: 12,
	diamond_outline: 12,
};
const HEAD_ANGLE: Readonly<Record<string, number>> = { arrow: 20, bar: 90 };

interface HeadGeometry {
	readonly base: Point;
	readonly tip: Point;
	readonly size: number;
	readonly wings: readonly [Point, Point];
}

function headGeometry(
	points: readonly Point[],
	outline: StrokeOps,
	end: "end" | "start",
	head: string,
): HeadGeometry | undefined {
	const index = end === "start" ? 1 : outline.length - 1;
	const curve = outline[index]?.data;
	const before = outline[index - 1]?.data;
	if (curve?.length !== 6 || !before) return undefined;
	const from = before.slice(-2) as [number, number];
	const [ax, ay, bx, by, toX, toY] = curve as [number, number, number, number, number, number];
	const along = (a: number, b: number, c: number, d: number) =>
		0.343 * d + 0.441 * c + 0.189 * b + 0.027 * a;
	const tip: Point = end === "start" ? from : [toX, toY];
	const behind: Point = [along(from[0], ax, bx, toX), along(from[1], ay, by, toY)];
	const reach = distance(tip, behind) || 1;
	const [last, neighbour] =
		end === "start" ? [points[0]!, points[1]!] : [points.at(-1)!, points.at(-2)!];
	const share = head.startsWith("diamond") ? 0.25 : 0.5;
	const size = Math.min(HEAD_SIZE[head] ?? 15, distance(last, neighbour) * share);
	const base: Point = [
		tip[0] - ((tip[0] - behind[0]) / reach) * size,
		tip[1] - ((tip[1] - behind[1]) / reach) * size,
	];
	const angle = HEAD_ANGLE[head] ?? 25;
	const manyFooted = head === "crowfoot_many" || head === "crowfoot_one_or_many";
	const [turned, pivot] = manyFooted ? [tip, base] : [base, tip];
	return {
		base,
		tip,
		size,
		wings: [rotated(turned, pivot, -angle), rotated(turned, pivot, angle)],
	};
}

function arrowhead(
	element: DrawnElement,
	points: readonly Point[],
	outline: StrokeOps,
	end: "end" | "start",
	head: string,
	paper: string,
): PaintedPath[] {
	const geometry = headGeometry(points, outline, end, head);
	if (!geometry) return [];
	const { base, tip, wings } = geometry;
	const options = roughOptions(element);
	const calmer = { ...options, roughness: Math.min(1, options.roughness) };
	const ink = head.endsWith("_outline") ? paper : element.strokeColor;
	if (head === "circle" || head === "circle_outline" || head === "dot") {
		const diameter = distance(base, tip) + element.strokeWidth - 2;
		const shape = roughEllipse(
			tip,
			[diameter, diameter],
			{ ...options, roughness: Math.min(0.5, options.roughness) },
			"solid",
		);
		return paintedShape(shape, element, ink, {});
	}
	if (head.startsWith("triangle"))
		return paintedShape(roughPolygon([tip, ...wings, tip], calmer, "solid"), element, ink, {});
	if (head.startsWith("diamond")) {
		const neighbour = end === "start" ? points[1]! : points.at(-2)!;
		const reach = distance(tip, neighbour) || 1;
		const far: Point = [
			tip[0] + ((neighbour[0] - tip[0]) / reach) * geometry.size * 2,
			tip[1] + ((neighbour[1] - tip[1]) / reach) * geometry.size * 2,
		];
		return paintedShape(
			roughPolygon([tip, wings[0], far, wings[1], tip], calmer, "solid"),
			element,
			ink,
			{},
		);
	}
	const dash = element.strokeStyle === "dotted" ? { dash: `1.5 ${4 + element.strokeWidth}` } : {};
	const strokes: (readonly [Point, Point])[] =
		head === "crowfoot_one"
			? [wings]
			: wings.map((wing) => [wing, head.startsWith("crowfoot") ? base : tip] as const);
	const crossbar =
		head === "crowfoot_one_or_many"
			? headGeometry(points, outline, end, "crowfoot_one")?.wings
			: undefined;
	return [...strokes, ...(crossbar ? [crossbar] : [])].flatMap((ends) =>
		paintedShape(
			roughLine(ends, head === "crowfoot_one" ? options : calmer),
			element,
			"none",
			dash,
		),
	);
}

function paintedFill(
	{ fill, fillRule, hatch }: Omit<RoughShape, "outline">,
	element: DrawnElement,
	color: string,
): PaintedPath[] {
	if (hatch)
		return [
			{ d: pathData(hatch), fill: "none", stroke: color, strokeWidth: element.strokeWidth / 2 },
		];
	if (!fill) return [];
	const painted = { d: pathData(fill), fill: color, stroke: "none", strokeWidth: 0 };
	return [fillRule ? { ...painted, fillRule } : painted];
}

function paintedShape(
	shape: RoughShape,
	element: DrawnElement,
	fillColor: string,
	dash: { readonly dash?: string },
): PaintedPath[] {
	const strokeWidth = element.strokeWidth + (element.strokeStyle === "solid" ? 0 : 0.5);
	return [
		...paintedFill(shape, element, fillColor),
		{
			d: pathData(shape.outline),
			fill: "none",
			stroke: element.strokeColor,
			strokeWidth,
			...dash,
		},
	];
}

export function elementStrokes(element: DrawnElement, paper: string): PaintedPath[] {
	const { points } = element;
	const dash = dashOf(element);
	if (!points) return paintedShape(closedShape(element), element, element.backgroundColor, dash);
	if (points.length < 2) return [];
	if (element.type === "freedraw") return freehandStrokes(element, points);
	const shape = linearShape(element, points);
	const heads = (["start", "end"] as const).flatMap((end) => {
		const head = element.type === "arrow" ? element[`${end}Arrowhead`] : null;
		return head ? arrowhead(element, points, shape.outline, end, head, paper) : [];
	});
	return [...paintedShape(shape, element, element.backgroundColor, dash), ...heads];
}
