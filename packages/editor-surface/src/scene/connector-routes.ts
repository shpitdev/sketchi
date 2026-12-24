import {
	AXIS_ALIGNED_EPSILON,
	type AxisAlignedSegment,
	type CanvasComposedShapeKind,
	type CanvasPoint,
	type CanvasSide,
	canvasComposedOutlinePoint,
	cubicConnectorPoints,
	isCanvasComposedShape,
	segmentCrossesBoundsInterior,
	segmentsFromPoints,
	segmentsOverlapInterior,
} from "@sketchi/drawing";
import { routeEntersShape } from "@sketchi/drawing/excalidraw";

import { type Box, middleOfBox, unionOf } from "./scene-elements";
import { avoidable, runsThrough } from "./shape-crossings";

/** What an end of a connector joins; an end on nothing is an empty box where the end is. */
export interface ConnectorEnd extends Box {
	readonly id: string;
	readonly outline: CanvasComposedShapeKind | "diamond" | "ellipse" | "rectangle";
}
export type Route = readonly CanvasPoint[];
export type Ends = readonly [source: ConnectorEnd, target: ConnectorEnd];

export interface Connector {
	readonly curved: boolean;
	/** Whether it joins tables or classes, where an end marks a row and keeps its place on it. */
	readonly holdsRows?: boolean;
	readonly points: Route;
}

/** A drawn route with its level and upright runs, worked out once for every route that meets it. */
export interface Line {
	readonly points: Route;
	readonly runs: readonly AxisAlignedSegment[];
}

export const lineOf = (points: Route): Line => ({ points, runs: segmentsFromPoints(points) });

/** The shapes, and other connectors by id, that a new route should stay clear of. */
export interface Surroundings {
	readonly boxes: readonly ConnectorEnd[];
	readonly lines: ReadonlyMap<string, Line>;
}

const STUB = 24;
const ROW_MARGIN = 3;
const MINIMUM_RUN = 14;
const CROWDED = 14;
const READS_AS_ONE = 4;
const CROSSING = 16_000;
const MEETING = 400;
const POINT_COST = 60;
const HUGGING = 300;
/** The most a copy may grow to keep off the lines beside it: what crossing one costs. */
export const LONGEST_DETOUR = HUGGING;
const TOUCHING = 800;
const CLEARANCE = 8;
const DETOUR_PASSES = 4;
/** The first run that shows an end's marker and an optional table's ring before the line turns. */
export const RINGED_STUB = 48;
/** The shortest end run that shows a marker without a ring at its full size. */
export const FULL_MARKER_RUN = 40;
const BESIDE_LANES = 3;
const SWAPPED_SIDE = 600;
const UPRIGHT_LABEL_GAP = 8;
const LEVEL_LABEL_GAP = 5;
export const LOOP_LABEL_GAP = 10;
const SIDES = ["top", "right", "bottom", "left"] as const;
const OUTWARD: Readonly<Record<CanvasSide, CanvasPoint>> = {
	top: { x: 0, y: -1 },
	right: { x: 1, y: 0 },
	bottom: { x: 0, y: 1 },
	left: { x: -1, y: 0 },
};

const isUpright = (side: CanvasSide) => side === "top" || side === "bottom";

function outlinePoint(end: ConnectorEnd, side: CanvasSide, ratio: number): CanvasPoint {
	const depth = isUpright(side) ? end.height : end.width;
	const off = Math.abs(2 * ratio - 1);
	const { outline } = end;
	const inset =
		outline === "ellipse"
			? (depth / 2) * (1 - Math.sqrt(Math.max(0, 1 - off * off)))
			: outline === "diamond"
				? (depth / 2) * off
				: 0;
	const x = end.x + end.width * ratio;
	const y = end.y + end.height * ratio;
	const point = {
		top: { x, y: end.y + inset },
		right: { x: end.x + end.width - inset, y },
		bottom: { x, y: end.y + end.height - inset },
		left: { x: end.x + inset, y },
	}[side];
	return isCanvasComposedShape(outline)
		? canvasComposedOutlinePoint({ ...end, shape: outline }, side, point)
		: point;
}

function sideLeft(end: ConnectorEnd, point: CanvasPoint, next: CanvasPoint): CanvasSide {
	if (Math.abs(point.x - next.x) < 0.01) return next.y < point.y ? "top" : "bottom";
	if (Math.abs(point.y - next.y) < 0.01) return next.x < point.x ? "left" : "right";
	const across = (point.x - end.x - end.width / 2) / end.width;
	const down = (point.y - end.y - end.height / 2) / end.height;
	if (Math.abs(across) > Math.abs(down)) return across < 0 ? "left" : "right";
	return down < 0 ? "top" : "bottom";
}

/** Where a route's end lands once its shape has moved or been resized. */
function movedEnd(
	before: ConnectorEnd,
	after: ConnectorEnd,
	point: CanvasPoint,
	next: CanvasPoint,
): CanvasPoint {
	if (before.width === after.width && before.height === after.height)
		return { x: point.x + after.x - before.x, y: point.y + after.y - before.y };
	const side = sideLeft(before, point, next);
	const ratio = isUpright(side)
		? (point.x - before.x) / before.width
		: (point.y - before.y) / before.height;
	return outlinePoint(after, side, Math.min(0.95, Math.max(0.05, ratio)));
}

/** Whether a run strays from its axis too little to see, as float noise or a half-pixel shape does. */
const looksStraight = (off: number, along: number) =>
	off <= AXIS_ALIGNED_EPSILON || (off <= 1 && off <= along * 0.02);

/** Makes a route that looks square exactly square; one with a slope to see stays as it is. */
export function squaredOff(points: Route): Route {
	const exact: CanvasPoint[] = [];
	for (const point of points) {
		const last = exact.at(-1);
		const [across, down] = last
			? [Math.abs(point.x - last.x), Math.abs(point.y - last.y)]
			: [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
		exact.push({
			x: last && looksStraight(across, down) ? last.x : point.x,
			y: last && looksStraight(down, across) ? last.y : point.y,
		});
	}
	return isSquare(exact) ? exact : points;
}

/** Drops repeated points and bends a straight run passes through; a run that doubles back keeps its. */
function simplified(points: readonly CanvasPoint[]): CanvasPoint[] {
	const kept: CanvasPoint[] = [];
	for (const point of points) {
		const last = kept.at(-1);
		if (last && Math.hypot(last.x - point.x, last.y - point.y) < 0.01) continue;
		const before = kept.at(-2);
		if (
			last &&
			before &&
			((before.x === last.x && last.x === point.x) ||
				(before.y === last.y && last.y === point.y)) &&
			(last.x - before.x) * (point.x - last.x) + (last.y - before.y) * (point.y - last.y) > 0
		)
			kept.pop();
		kept.push(point);
	}
	return kept;
}

const isSquare = (points: readonly CanvasPoint[]) =>
	points
		.slice(1)
		.every((point, index) => point.x === points[index]!.x || point.y === points[index]!.y);

function straightBetween(
	[source, target]: Ends,
	from: readonly [CanvasPoint, CanvasPoint],
): CanvasPoint[] | undefined {
	const upright = from[0].x === from[1].x;
	const span = (end: ConnectorEnd) => {
		const [start, size] = upright ? [end.x, end.width] : [end.y, end.height];
		return [start + size * 0.2, start + size * 0.8] as const;
	};
	const [a, b] = [span(source), span(target)];
	const [low, high] = [Math.max(a[0], b[0]), Math.min(a[1], b[1])];
	if (low > high) return undefined;
	const forward = upright ? from[1].y > from[0].y : from[1].x > from[0].x;
	const along = Math.round(Math.min(high, Math.max(low, upright ? from[1].x : from[1].y)));
	const [out, into] = upright ? (["bottom", "top"] as const) : (["right", "left"] as const);
	const at = (end: ConnectorEnd, side: CanvasSide) =>
		outlinePoint(end, side, upright ? (along - end.x) / end.width : (along - end.y) / end.height);
	const points = [at(source, forward ? out : into), at(target, forward ? into : out)];
	return points.map((point) => (upright ? { ...point, x: along } : { ...point, y: along }));
}

/** A straight run through the end whose shape moved, or undefined where it misses the other shape. */
function levelWithMoved(
	start: CanvasPoint,
	end: CanvasPoint,
	upright: boolean,
	before: Ends,
	after: Ends,
): CanvasPoint[] | undefined {
	const hasMoved = (index: 0 | 1) =>
		before[index].x !== after[index].x || before[index].y !== after[index].y;
	if (hasMoved(0) === hasMoved(1)) return undefined;
	const [moved, still] = hasMoved(0) ? [start, after[1]] : [end, after[0]];
	const [at, from, size] = upright
		? [moved.x, still.x, still.width]
		: [moved.y, still.y, still.height];
	if (at < from + ROW_MARGIN || at > from + size - ROW_MARGIN) return undefined;
	return [start, end].map((point) => (upright ? { ...point, x: at } : { ...point, y: at }));
}

function slid(
	route: readonly CanvasPoint[],
	start: CanvasPoint,
	end: CanvasPoint,
	ends: Ends,
	rowsBefore?: Ends,
): CanvasPoint[] {
	const last = route.length - 1;
	if (!isSquare(route)) return [start, ...route.slice(1, -1), end];
	const upright = route[0]!.x === route[1]!.x;
	if (last === 1) {
		if (upright ? start.x === end.x : start.y === end.y) return [start, end];
		const straight = rowsBefore
			? levelWithMoved(start, end, upright, rowsBefore, ends)
			: straightBetween(ends, [
					start,
					upright ? { x: start.x, y: end.y } : { x: end.x, y: start.y },
				]);
		if (straight) return straight;
		const middle = upright ? (start.y + end.y) / 2 : (start.x + end.x) / 2;
		return upright
			? [start, { x: start.x, y: middle }, { x: end.x, y: middle }, end]
			: [start, { x: middle, y: start.y }, { x: middle, y: end.y }, end];
	}
	const points = [...route];
	const leavesUpright = route[last]!.x === route[last - 1]!.x;
	points[0] = start;
	points[last] = end;
	points[1] = upright ? { ...points[1]!, x: start.x } : { ...points[1]!, y: start.y };
	points[last - 1] = leavesUpright
		? { ...points[last - 1]!, x: end.x }
		: { ...points[last - 1]!, y: end.y };
	return points;
}

function bent(route: readonly CanvasPoint[], start: CanvasPoint, end: CanvasPoint): CanvasPoint[] {
	const last = route.length - 1;
	const [first, final] = [route[0]!, route[last]!];
	return route.map((point, index) => {
		const share = index / last;
		const shift = (from: number, to: number, a: number, b: number) =>
			(from - a) * (1 - share) + (to - b) * share;
		return {
			x: Math.round((point.x + shift(start.x, end.x, first.x, final.x)) * 100) / 100,
			y: Math.round((point.y + shift(start.y, end.y, first.y, final.y)) * 100) / 100,
		};
	});
}

const bindable = ({ height, outline, width, x, y }: ConnectorEnd) => ({
	type: outline === "ellipse" || outline === "diamond" ? outline : "rectangle",
	x,
	y,
	width,
	height,
	roundness: null,
});

function folds(points: readonly CanvasPoint[], [source, target]: Ends): boolean {
	const route = points.map(({ x, y }) => [x, y] as const);
	return (
		(source.width > 0 && routeEntersShape(route, bindable(source), "start")) ||
		(target.width > 0 && routeEntersShape(route, bindable(target), "end"))
	);
}

function doublesBack(points: Route): boolean {
	return points.slice(2).some((point, index) => {
		const [before, middle] = [points[index]!, points[index + 1]!];
		return (
			(middle.x - before.x) * (point.x - middle.x) + (middle.y - before.y) * (point.y - middle.y) <
			-0.01
		);
	});
}

const runLength = (from: CanvasPoint, to: CanvasPoint) => Math.hypot(from.x - to.x, from.y - to.y);

export function routeLength(route: Route): number {
	let length = 0;
	for (let index = 1; index < route.length; index += 1)
		length += runLength(route[index - 1]!, route[index]!);
	return length;
}

const isSharedBy = (run: AxisAlignedSegment, other: AxisAlignedSegment) =>
	segmentsOverlapInterior(run, other, READS_AS_ONE);

const sharedRuns = (a: Line, b: Line) =>
	b.runs.filter((theirs) => a.runs.some((run) => isSharedBy(run, theirs))).length;

export const sharesRun = (a: Line, b: Line) => sharedRuns(a, b) > 0;

export const crosses = ({ runs }: Line, box: Box) =>
	runs.some((run) => segmentCrossesBoundsInterior(run, box));

const crossedBoxes = <Shape extends Box>(line: Line, boxes: readonly Shape[]) =>
	boxes.filter((box) => crosses(line, box));

const NO_ONE: ReadonlySet<string> = new Set();

/** How much a route runs through or along, leaving out the lines of its `siblings`. */
function obstruction(
	line: Line,
	{ boxes, lines }: Surroundings,
	siblings: ReadonlySet<string> = NO_ONE,
): number {
	let sum = crossedBoxes(line, boxes).length * 10;
	for (const [id, other] of lines) if (!siblings.has(id)) sum += sharedRuns(line, other);
	return sum;
}

/** Runs in order of where they lie, so the ones beside a run are found without trying them all. */
class RunsByPlace {
	private readonly level: readonly AxisAlignedSegment[];
	private readonly upright: readonly AxisAlignedSegment[];

	constructor(runs: readonly AxisAlignedSegment[]) {
		const inOrder = runs.toSorted((a, b) => a.staticCoordinate - b.staticCoordinate);
		this.level = inOrder.filter(({ orientation }) => orientation === "horizontal");
		this.upright = inOrder.filter(({ orientation }) => orientation === "vertical");
	}

	within(run: AxisAlignedSegment, reach: number): AxisAlignedSegment[] {
		const runs = run.orientation === "horizontal" ? this.level : this.upright;
		let [low, high] = [0, runs.length];
		while (low < high) {
			const middle = (low + high) >> 1;
			if (runs[middle]!.staticCoordinate < run.staticCoordinate - reach) low = middle + 1;
			else high = middle;
		}
		const found: AxisAlignedSegment[] = [];
		for (let at = low; at < runs.length; at += 1) {
			if (runs[at]!.staticCoordinate > run.staticCoordinate + reach) break;
			found.push(runs[at]!);
		}
		return found;
	}
}

const grown = ({ height, width, x, y }: Box, by: number): Box => ({
	x: x - by,
	y: y - by,
	width: width + by * 2,
	height: height + by * 2,
});

/** A shape's box with the room a route should leave around it. */
interface ClearedBox extends Box {
	readonly shape: Box;
}

const withClearance = (shape: Box): ClearedBox => ({ shape, ...grown(shape, CLEARANCE) });

/** Adds the shapes and lines a route meets or hugs to its cost, and stops once that passes `limit`. */
function withMeetings(
	drawn: number,
	line: Line,
	boxes: readonly ClearedBox[],
	others: RunsByPlace,
	sharing: number,
	limit: number,
): number {
	let cost = drawn;
	for (const box of boxes) {
		if (cost > limit) return cost;
		if (!crosses(line, box)) continue;
		cost += crosses(line, box.shape) ? CROSSING : TOUCHING;
	}
	for (const [index, run] of line.runs.entries()) {
		if (cost > limit) return cost;
		let isHugging = false;
		for (const other of others.within(run, CROWDED)) {
			const apart = Math.abs(run.staticCoordinate - other.staticCoordinate);
			const beside = Math.min(run.max, other.max) - Math.max(run.min, other.min);
			isHugging ||= apart < CROWDED && beside > CROWDED;
			if (apart > READS_AS_ONE || beside <= READS_AS_ONE) continue;
			const isCounted = line.runs.some((earlier, at) => at < index && isSharedBy(earlier, other));
			if (!isCounted) cost += sharing;
			if (cost > limit) return cost;
		}
		if (isHugging) cost += HUGGING;
	}
	return cost;
}

/** How far along its side each end of a route sits, from 0 to 1. */
type Ports = readonly [leaving: number, arriving: number];

const MIDDLES: Ports = [0.5, 0.5];
const BESIDE_MIDDLES: readonly Ports[] = [0.3, 0.5, 0.7].flatMap((leaving) =>
	[0.3, 0.5, 0.7].flatMap((arriving): Ports[] =>
		leaving === 0.5 && arriving === 0.5 ? [] : [[leaving, arriving]],
	),
);

/** A place on a shape's side where a route may end. */
interface Door {
	readonly at: number;
	readonly point: CanvasPoint;
	readonly side: CanvasSide;
}

/** The sides a route may leave and enter by, and how far along them. */
interface Doors {
	readonly arriving: readonly CanvasSide[];
	readonly leaving: readonly CanvasSide[];
	readonly ports: Ports;
}

const anySideAt = (ports: Ports): Doors => ({ arriving: SIDES, leaving: SIDES, ports });

/** A row can be joined from the left or the right; a class's top or bottom only where it is. */
function rowDoors(route: Route, [source, target]: Ends): Doors {
	const doorAt = (end: ConnectorEnd, point: CanvasPoint, next: CanvasPoint) => {
		const side = sideLeft(end, point, next);
		return isUpright(side)
			? { at: (point.x - end.x) / end.width, sides: [side] }
			: { at: (point.y - end.y) / end.height, sides: ["left", "right"] as const };
	};
	const leaving = doorAt(source, route[0]!, route[1]!);
	const arriving = doorAt(target, route.at(-1)!, route.at(-2)!);
	return { arriving: arriving.sides, leaving: leaving.sides, ports: [leaving.at, arriving.at] };
}

/** Whether a line runs through a label or leaves too little space beside it. */
export const crowdsLabel = (line: Line, label: Box) => crosses(line, grown(label, LEVEL_LABEL_GAP));

/** Where a route may run between its ends: upright lanes by their x, level ones by their y. */
export interface Lanes {
	readonly level: readonly number[];
	readonly upright: readonly number[];
}

/** The lanes just past all of these. */
function lanesPast(boxes: readonly Box[], stub = STUB): Lanes {
	const { height, width, x, y } = grown(unionOf(boxes)!, stub);
	return { level: [y, y + height], upright: [x, x + width] };
}

/** Square routes along these lanes, without the ones whose length alone costs more than `limit`. */
function squareRoutes(
	[source, target]: Ends,
	{ arriving: arrivingSides, leaving: leavingSides, ports }: Doors,
	lanes: Lanes,
	limit = Number.POSITIVE_INFINITY,
	stub = STUB,
): CanvasPoint[][] {
	const [leavingAt, arrivingAt] = ports;
	const doorAt = (end: ConnectorEnd, side: CanvasSide, along: number) => {
		const at = outlinePoint(end, side, along);
		const { x, y } = OUTWARD[side];
		return { at, outside: { x: at.x + x * stub, y: at.y + y * stub } };
	};
	const entries = arrivingSides.map((side) => doorAt(target, side, arrivingAt));
	const between = leavingSides.flatMap((side) => {
		const { at: start, outside: out } = doorAt(source, side, leavingAt);
		return entries.flatMap(({ at: end, outside: into }) => {
			const least = Math.abs(into.x - out.x) + Math.abs(into.y - out.y) + 2 * stub;
			if (least + 2 * POINT_COST > limit) return [];
			const middles: CanvasPoint[][] = [
				[{ x: out.x, y: into.y }],
				[{ x: into.x, y: out.y }],
				...[(out.x + into.x) / 2, ...lanes.upright].map((x) => [
					{ x, y: out.y },
					{ x, y: into.y },
				]),
				...[(out.y + into.y) / 2, ...lanes.level].map((y) => [
					{ x: out.x, y },
					{ x: into.x, y },
				]),
			];
			return middles.flatMap((middle) => {
				const points = [start, out, ...middle, into, end];
				return routeLength(points) + 2 * POINT_COST > limit ? [] : [simplified(points)];
			});
		});
	});
	const isLoop = source.id !== "" && source.id === target.id;
	if (isLoop || leavingSides.length < SIDES.length || arrivingSides.length < SIDES.length)
		return between;
	const centers = [source, target].map((end) => ({
		x: end.x + end.width / 2,
		y: end.y + end.height / 2,
	})) as [CanvasPoint, CanvasPoint];
	const straight = [
		straightBetween(
			[source, target],
			[
				{ x: centers[1].x, y: centers[0].y },
				{ x: centers[1].x, y: centers[1].y },
			],
		),
		straightBetween(
			[source, target],
			[
				{ x: centers[0].x, y: centers[1].y },
				{ x: centers[1].x, y: centers[1].y },
			],
		),
	].filter((route) => route !== undefined);
	return [...straight, ...between];
}

/** The part of a drawing that a route past these shapes can reach. */
function reachOf(passing: readonly Box[]): Box {
	return grown(unionOf(passing)!, STUB + CROWDED);
}

const reaches = (box: Box, { max, min, orientation, staticCoordinate }: AxisAlignedSegment) => {
	const [at, size, from, length] =
		orientation === "horizontal"
			? [box.y, box.height, box.x, box.width]
			: [box.x, box.width, box.y, box.height];
	return (
		staticCoordinate >= at && staticCoordinate <= at + size && max >= from && min <= from + length
	);
};

const meet = (a: Box, b: Box) =>
	a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y;

const entersEitherBox = (line: Line, ends: Ends) => ends.some((end) => crosses(line, end));

/** An end on a slanted or round side starts inside its shape's box, so its own run may cross that. */
const entersPastItsEnds = ({ runs }: Line, [source, target]: Ends) =>
	runs.some(
		(run) =>
			(!run.isFirstSegment && segmentCrossesBoundsInterior(run, source)) ||
			(!run.isLastSegment && segmentCrossesBoundsInterior(run, target)),
	);

/** How a square route is looked for. */
interface Search {
	readonly entersEnds: (line: Line, ends: Ends) => boolean;
	/** Whether a route that runs along another line tries the lanes beside it or other ports. */
	readonly offLines: "lanes" | "ports";
	/** What running along another line costs. */
	readonly sharing: number;
}

const FOLLOWING: Search = { entersEnds: entersEitherBox, offLines: "ports", sharing: MEETING };
const ROUND_SHAPES: Search = {
	entersEnds: entersPastItsEnds,
	offLines: "lanes",
	sharing: MEETING * 4,
};

interface Nearby {
	readonly boxes: readonly ClearedBox[];
	readonly others: RunsByPlace;
}

interface Priced {
	readonly cost: number;
	readonly points: Route;
}

const costToDraw = (points: Route) =>
	routeLength(points) +
	points.length * POINT_COST +
	(doublesBack(points) || points.length < 2 ? 100_000 : 0);

/** Prices the shortest first and stops where length alone costs more than the best so far. */
function cheapest(
	candidates: readonly Route[],
	ends: Ends,
	{ boxes, others }: Nearby,
	{ entersEnds, sharing }: Search,
	known?: Priced,
): Priced {
	const inOrder = candidates
		.map((points, index) => ({ index, least: costToDraw(points), points }))
		.toSorted((a, b) => a.least - b.least);
	let best = { cost: Number.POSITIVE_INFINITY, index: -1, points: candidates[0] ?? [], ...known };
	for (const { index, least, points } of inOrder) {
		if (least > best.cost) break;
		const line = lineOf(points);
		const enters = points.length > 2 && entersEnds(line, ends);
		const drawn = least + (enters ? 100_000 : 0);
		const cost = withMeetings(drawn, line, boxes, others, sharing, best.cost);
		if (cost < best.cost || (cost === best.cost && index < best.index))
			best = { cost, index, points };
	}
	return best;
}

/**
 * The cheapest square route. It is offered lanes beside what `drawn` meets, then, while it still
 * meets something, beside that and beside the shapes too close to it to pass between.
 */
function detour(
	ends: Ends,
	around: Surroundings,
	search: Search,
	doors: Doors = anySideAt(MIDDLES),
	drawn: Route = [],
): Route {
	const { offLines } = search;
	const boxes = avoidable(around.boxes, ends);
	const blockers = new Set<Box>();
	const known = { level: new Set<number>(), upright: new Set<number>() };
	const nearby = (): Nearby => {
		const reach = reachOf([...ends, ...blockers]);
		return {
			boxes: boxes.filter((box) => meet(box, reach)).map(withClearance),
			others: new RunsByPlace(
				[...around.lines.values()].flatMap(({ runs }) => runs.filter((run) => reaches(reach, run))),
			),
		};
	};
	const lanesBeside = (route: Route): Lanes => {
		const found = { level: new Set<number>(), upright: new Set<number>() };
		const line = lineOf(route);
		const crossed = new Set(crossedBoxes(line, near.boxes).map(({ shape }) => shape));
		const walls = crossed.size > 0 ? [...blockers].map((box) => grown(box, STUB)) : [];
		for (const box of boxes) {
			if (blockers.has(box) || !(crossed.has(box) || walls.some((wall) => meet(wall, box))))
				continue;
			blockers.add(box);
			const { height, width, x, y } = grown(box, STUB);
			found.upright.add(x).add(x + width);
			found.level.add(y).add(y + height);
		}
		for (const run of offLines === "lanes" ? line.runs : [])
			for (const other of near.others.within(run, READS_AS_ONE)) {
				if (!isSharedBy(run, other)) continue;
				const beside = other.orientation === "horizontal" ? found.level : found.upright;
				beside.add(other.staticCoordinate - CROWDED).add(other.staticCoordinate + CROWDED);
			}
		const fresh = (lanes: Set<number>, old: Set<number>) =>
			[...lanes].filter((lane) => !old.has(lane) && old.add(lane));
		return {
			level: fresh(found.level, known.level),
			upright: fresh(found.upright, known.upright),
		};
	};
	let near = nearby();
	const [past, beside] = [lanesPast(ends), lanesBeside(drawn)];
	near = nearby();
	const lanes = {
		level: [...past.level, ...beside.level],
		upright: [...past.upright, ...beside.upright],
	};
	let best = cheapest(squareRoutes(ends, doors, lanes), ends, near, search);
	for (let pass = 0; pass < DETOUR_PASSES; pass += 1) {
		const more = lanesBeside(best.points);
		if (more.level.length + more.upright.length === 0) break;
		near = nearby();
		best = cheapest(squareRoutes(ends, doors, more, best.cost), ends, near, search, best);
	}
	const last = lineOf(best.points);
	const isSettled =
		offLines === "lanes"
			? crossedBoxes(last, boxes).length === 0
			: obstruction(last, { ...around, boxes }) === 0;
	if (isSettled) return best.points;
	const atOtherPorts = BESIDE_MIDDLES.flatMap((ports) =>
		squareRoutes(ends, anySideAt(ports), lanesPast(ends), best.cost),
	);
	return cheapest(atOtherPorts, ends, near, search, best).points;
}

/** A curve leaving and entering square to the sides that face each other. */
function curveBetween(ends: Ends, boxes: readonly ConnectorEnd[]): Route {
	const [source, target] = ends;
	const shapes = avoidable(boxes, ends);
	const curves = SIDES.flatMap((leaving) =>
		SIDES.map((arriving) => {
			const [start, end] = [
				outlinePoint(source, leaving, 0.5),
				outlinePoint(target, arriving, 0.5),
			];
			const length = runLength(start, end);
			const reach = Math.max(length / 3, MINIMUM_RUN);
			const beside = (point: CanvasPoint, side: CanvasSide) => ({
				x: point.x + OUTWARD[side].x * reach,
				y: point.y + OUTWARD[side].y * reach,
			});
			const points = cubicConnectorPoints([
				start,
				beside(start, leaving),
				beside(end, arriving),
				end,
			]);
			const turns = isUpright(leaving) === isUpright(arriving) ? 0 : length / 2;
			const met = shapes.filter((shape) => runsThrough(points, shape)).length * CROSSING;
			return { cost: length + turns + met + (folds(points, ends) ? 100_000 : 0), points };
		}),
	);
	return curves.reduce((best, next) => (next.cost < best.cost ? next : best)).points;
}

export const routeBetween = (curved: boolean, ends: Ends, around: Surroundings): Route =>
	curved ? curveBetween(ends, around.boxes) : detour(ends, around, FOLLOWING);

/** Whether two shapes are far enough apart to draw a connector between; one inside the other is. */
function hasRoom([source, target]: Ends): boolean {
	if (source.width === 0 || target.width === 0 || source.id === target.id) return true;
	const across = Math.max(source.x, target.x);
	const down = Math.max(source.y, target.y);
	const right = Math.min(source.x + source.width, target.x + target.width);
	const bottom = Math.min(source.y + source.height, target.y + target.height);
	const holds = (box: Box) =>
		across === box.x &&
		down === box.y &&
		right === box.x + box.width &&
		bottom === box.y + box.height;
	return Math.max(across - right, down - bottom) >= MINIMUM_RUN || holds(source) || holds(target);
}

/** Keeps a loop's bends as far outside its shape as they were when the shape is resized. */
function loopAround(route: Route, before: ConnectorEnd, after: ConnectorEnd): CanvasPoint[] {
	const placed = (at: number, from: number, size: number, to: number, newSize: number) => {
		if (at <= from) return at + to - from;
		if (at >= from + size) return at + to + newSize - from - size;
		return to + ((at - from) / size) * newSize;
	};
	return route.map(({ x, y }) => ({
		x: placed(x, before.x, before.width, after.x, after.width),
		y: placed(y, before.y, before.height, after.y, after.height),
	}));
}

/**
 * A connector's route once its ends have moved from `before` to `after`. It keeps its bends while it
 * is no more obstructed than it was, leaving out siblings it was drawn along, such as an org chart's
 * other branches from one manager.
 */
export function followedRoute(
	connector: Connector,
	before: Ends,
	after: Ends,
	wasAround: Surroundings,
	around: Surroundings,
): Route {
	const route = connector.curved ? connector.points : simplified(squaredOff(connector.points));
	const last = route.length - 1;
	if (last < 1 || (!hasRoom(before) && hasRoom(after)))
		return routeBetween(connector.curved, after, around);
	const start = movedEnd(before[0], after[0], route[0]!, route[1]!);
	const end = movedEnd(before[1], after[1], route[last]!, route[last - 1]!);
	const shift = { x: start.x - route[0]!.x, y: start.y - route[0]!.y };
	if (
		Math.abs(end.x - route[last]!.x - shift.x) < 0.01 &&
		Math.abs(end.y - route[last]!.y - shift.y) < 0.01
	)
		return connector.points.map(({ x, y }) => ({ x: x + shift.x, y: y + shift.y }));
	if (connector.curved) {
		const points = bent(route, start, end);
		return folds(points, after) ? routeBetween(true, after, around) : points;
	}
	const isLoop = before[0].id !== "" && before[0].id === before[1].id;
	const bends = isLoop ? loopAround(route, before[0], after[0]) : route;
	const isResized = before.some(
		({ height, width }, index) => height !== after[index]!.height || width !== after[index]!.width,
	);
	const rowsBefore = connector.holdsRows && !isResized ? before : undefined;
	const laid = slid(bends, start, end, after, rowsBefore);
	const points = simplified(laid);
	const line = lineOf(points);
	// An end run closed up to nothing leaves the next one lying along the shape's side.
	const keepsEndRuns =
		runLength(laid[0]!, laid[1]!) > 0.5 && runLength(laid.at(-1)!, laid.at(-2)!) > 0.5;
	const isSound =
		points.length > 1 &&
		keepsEndRuns &&
		!doublesBack(points) &&
		runLength(points[0]!, points[1]!) >= MINIMUM_RUN &&
		runLength(points.at(-1)!, points.at(-2)!) >= MINIMUM_RUN &&
		!folds(points, after);
	if (isLoop) return points;
	if (isSound && obstruction(line, around) === 0) return points;
	const drawn = lineOf(route);
	const siblings = new Set(
		[...wasAround.lines].flatMap(([id, other]) => (sharesRun(drawn, other) ? [id] : [])),
	);
	const blocked = isSound ? obstruction(line, around, siblings) : Number.POSITIVE_INFINITY;
	if (blocked <= obstruction(drawn, wasAround, siblings)) return points;
	const rows = connector.holdsRows && !keepsEndRuns ? rowDoors(route, before) : undefined;
	const rerouted = detour(after, around, FOLLOWING, rows);
	return obstruction(lineOf(rerouted), around, siblings) < blocked ? rerouted : points;
}

/**
 * A route clear of shapes put on `connector` while its ends stayed, or undefined when none runs
 * through fewer. A line drawn with a slope is somebody's own and stays.
 */
export function routeAround(
	connector: Connector,
	ends: Ends,
	around: Surroundings,
): Route | undefined {
	const route = connector.curved ? connector.points : squaredOff(connector.points);
	if (route.length < 2 || (!connector.curved && !isSquare(route))) return undefined;
	const cuts = (points: Route) => around.boxes.filter((shape) => runsThrough(points, shape)).length;
	if (connector.curved) {
		const next = curveBetween(ends, around.boxes);
		return !folds(next, ends) && cuts(next) < cuts(route) ? next : undefined;
	}
	const isClearer = (next: Route) =>
		!doublesBack(next) && !entersPastItsEnds(lineOf(next), ends) && cuts(next) < cuts(route);
	const doors = connector.holdsRows ? rowDoors(route, ends) : undefined;
	const next = detour(ends, around, ROUND_SHAPES, doors, route);
	if (isClearer(next)) return next;
	// A line from a class's top or bottom marks no row, so it may leave by another side.
	const isOnRow = [...(doors?.leaving ?? []), ...(doors?.arriving ?? [])].includes("left");
	return doors && !isOnRow
		? [detour(ends, around, ROUND_SHAPES, undefined, route)].find(isClearer)
		: undefined;
}

/** Whether the runs at both ends of a route would put their rings together or fold it into an S. */
function isFoldedOnItself(points: Route): boolean {
	const { runs } = lineOf(points);
	if (runs.length < 2) return false;
	const [first, last] = [runs[0]!, runs.at(-1)!];
	if (first.orientation !== last.orientation) return false;
	if (Math.min(first.max, last.max) <= Math.max(first.min, last.min)) return false;
	const [start, out, into, end] = [points[0]!, points[1]!, points.at(-2)!, points.at(-1)!];
	const isOpposite =
		(out.x - start.x) * (into.x - end.x) + (out.y - start.y) * (into.y - end.y) < 0;
	return isOpposite || Math.abs(first.staticCoordinate - last.staticCoordinate) <= CROWDED;
}

/**
 * A longer way between two tables that leave a line no room for its rings, or undefined when every
 * such way runs through a shape or has no room either. It leaves from the rows of `before` where it
 * can; a loop on one table does whenever a way from its rows is clear.
 */
export function ringedRoute(
	route: Route,
	before: Ends,
	after: Ends,
	around: Surroundings,
	hasRoom: (route: Route) => boolean,
): Route | undefined {
	const boxes = avoidable(around.boxes, after).map(withClearance);
	const others = new RunsByPlace([...around.lines.values()].flatMap(({ runs }) => runs));
	const past = [0, 1, 2].map((lane) => lanesPast(after, RINGED_STUB + lane * CROWDED));
	const lanes = {
		level: past.flatMap(({ level }) => level),
		upright: past.flatMap(({ upright }) => upright),
	};
	const showsRings = (points: Route) =>
		points.length > 2 &&
		!doublesBack(points) &&
		runLength(points[0]!, points[1]!) >= RINGED_STUB &&
		runLength(points.at(-1)!, points.at(-2)!) >= RINGED_STUB &&
		!isFoldedOnItself(points) &&
		hasRoom(points);
	const isClear = ({ points }: Priced) =>
		crossedBoxes(lineOf(points), [...around.boxes, ...after]).length === 0;
	const isLoop = after[0].id === after[1].id;
	const onRows = rowDoors(route, before);
	let best: Priced | undefined;
	for (const doors of [onRows, ...[MIDDLES, ...BESIDE_MIDDLES].map(anySideAt)]) {
		const longer = squareRoutes(after, doors, lanes, undefined, RINGED_STUB).filter(showsRings);
		if (longer.length === 0) continue;
		best = cheapest(longer, after, { boxes, others }, FOLLOWING, best);
		if (best.cost === costToDraw(best.points) || (isLoop && doors === onRows && isClear(best)))
			break;
	}
	return best && isClear(best) ? best.points : undefined;
}

const ROW_SIDES = ["left", "right"] as const;

const sidesOf = (route: Route, [source, target]: Ends) => [
	sideLeft(source, route[0]!, route[1]!),
	sideLeft(target, route.at(-1)!, route.at(-2)!),
];

/** Whether a route turns twice so close together that it reads as a kink. */
export const hasKink = (route: Route) =>
	route.slice(1).some((point, index) => runLength(route[index]!, point) < MINIMUM_RUN);

/** How often a line crosses these others. */
export const crossings = (line: Line, others: Surroundings["lines"]) => {
	let count = 0;
	for (const other of others.values())
		for (const run of line.runs)
			for (const { max, min, orientation, staticCoordinate } of other.runs)
				if (
					run.orientation !== orientation &&
					run.min < staticCoordinate &&
					staticCoordinate < run.max &&
					min < run.staticCoordinate &&
					run.staticCoordinate < max
				)
					count += 1;
	return count;
};

/**
 * Ways between the rows a connector joined in `before` that turn only once between the tables, or
 * beside both, and run straight past each end's marker and ring. There is at most one for each pair
 * of sides, the best first, and none where the connector is on its rows `now`.
 */
export function routesOnRows(
	route: Route,
	now: Route,
	before: Ends,
	after: Ends,
	around: Surroundings,
	isRinged: readonly [boolean, boolean],
): readonly Route[] {
	const { arriving, leaving, ports } = rowDoors(route, before);
	if (isUpright(leaving[0]!) || isUpright(arriving[0]!)) return [];
	const [source, target] = after;
	const sides = sidesOf(route, before);
	const sidesNow = sidesOf(now, after);
	const isOnRows = rowDoors(now, after).ports.every(
		(port, index) =>
			sidesNow[index] === sides[index] && Math.abs(port - ports[index]!) * after[index]!.height < 1,
	);
	if (isOnRows) return [];
	const others = new RunsByPlace([...around.lines.values()].flatMap(({ runs }) => runs));
	const boxes = avoidable(around.boxes, after).map(withClearance);
	const limit = obstruction(lineOf(now), around);
	const best = ROW_SIDES.flatMap((from) =>
		ROW_SIDES.flatMap((to) => {
			const start = outlinePoint(source, from, ports[0]);
			const end = outlinePoint(target, to, ports[1]);
			const [out, into] = [OUTWARD[from].x, OUTWARD[to].x];
			const [outRun, intoRun] = isRinged.map((has) => (has ? RINGED_STUB : STUB)) as [
				number,
				number,
			];
			const [first, last] = [start.x + out * outRun, end.x + into * intoRun];
			const beside = out > 0 ? Math.max(first, last) : Math.min(first, last);
			const count = out === into ? BESIDE_LANES : Math.floor(((last - first) * out) / CROWDED) + 1;
			const lanes = Array.from({ length: Math.max(0, count) }, (_, lane) =>
				out === into ? beside + out * lane * CROWDED : first + out * lane * CROWDED,
			);
			const swapped = Number(from !== sides[0]) + Number(to !== sides[1]);
			const priced = lanes.flatMap((x) => {
				const points = simplified([start, { x, y: start.y }, { x, y: end.y }, end]);
				const line = lineOf(points);
				if (obstruction(line, around) > limit || entersEitherBox(line, after)) return [];
				const drawnCost =
					costToDraw(points) + crossings(line, around.lines) * HUGGING + swapped * SWAPPED_SIDE;
				const cost = withMeetings(drawnCost, line, boxes, others, MEETING, Infinity);
				return [{ cost, points }];
			});
			return priced.length > 0 ? [priced.reduce((a, b) => (b.cost < a.cost ? b : a))] : [];
		}),
	);
	return best.toSorted((a, b) => a.cost - b.cost).map(({ points }) => points);
}

const freeParts = (room: number) =>
	room >= 6 * CROWDED ? [0.25, 0.5, 0.75] : room >= 2 * CROWDED ? [0.5] : [];
const foldedParts = (room: number) => (room >= 4 * CROWDED ? [0.25, 0.5, 0.75] : []);

/** Parts of the stretches along a side where no line ends: where one more may, given their length. */
function freePorts(
	end: ConnectorEnd,
	side: CanvasSide,
	lines: Surroundings["lines"],
	partsOf = freeParts,
): number[] {
	const [from, size] = isUpright(side) ? [end.x, end.width] : [end.y, end.height];
	const edge = outlinePoint(end, side, 0.5);
	const joined = [...lines.values()].flatMap(({ points }) =>
		[points[0]!, points.at(-1)!].flatMap(({ x, y }) => {
			const [along, off] = isUpright(side) ? [x, y - edge.y] : [y, x - edge.x];
			const isHere = Math.abs(off) <= CLEARANCE && along > from && along < from + size;
			return isHere ? [along] : [];
		}),
	);
	const stops = [from, ...joined.toSorted((a, b) => a - b), from + size];
	return stops.slice(1).flatMap((stop, index) => {
		const start = stops[index]!;
		const room = stop - start;
		return partsOf(room).map((part) => (start + room * part - from) / size);
	});
}

/** The same two doors moved level with each other where a line between them would barely turn. */
function straightened([source, target]: Ends, from: Door, to: Door) {
	const isFacing = OUTWARD[from.side].x === -OUTWARD[to.side].x && !isUpright(from.side);
	const y = (from.point.y + to.point.y) / 2;
	if (!isFacing || isUpright(to.side) || Math.abs(from.point.y - to.point.y) >= CROWDED) return [];
	const [leaving, arriving] = [source, target].map((end) => (y - end.y) / end.height);
	return [
		{
			from: { ...from, at: leaving!, point: { x: from.point.x, y } },
			to: { ...to, at: arriving!, point: { x: to.point.x, y } },
		},
	];
}

/** Lanes between two shapes that stand apart, as close together as lines may run. */
function lanesBetween([source, target]: Ends): Lanes {
	const within = (a: number, aSize: number, b: number, bSize: number) => {
		const [first, last] = [Math.min(a + aSize, b + bSize) + STUB, Math.max(a, b) - STUB];
		const count = Math.max(0, Math.floor((last - first) / CROWDED) + 1);
		return Array.from({ length: count }, (_, lane) => first + lane * CROWDED);
	};
	return {
		level: within(source.y, source.height, target.y, target.height),
		upright: within(source.x, source.width, target.x, target.width),
	};
}

/** The middles of gaps between a label and a line beside it that have room for one more line. */
export function lanesBesideLabels(labels: readonly Box[], lines: Surroundings["lines"]): Lanes {
	const runs = [...lines.values()].flatMap((line) => line.runs);
	const besideOne = (label: Box, orientation: AxisAlignedSegment["orientation"]) => {
		const [near, size, from, length] =
			orientation === "vertical"
				? [label.x, label.width, label.y, label.height]
				: [label.y, label.height, label.x, label.width];
		const passing = runs.filter(
			(run) => run.orientation === orientation && run.min < from + length && run.max > from,
		);
		const gapTo = (edge: number, past: 1 | -1) =>
			Math.min(
				...passing
					.map(({ staticCoordinate }) => (staticCoordinate - edge) * past)
					.filter((gap) => gap >= 0),
			);
		return (
			[
				[near, -1],
				[near + size, 1],
			] as const
		).flatMap(([edge, past]) => {
			const gap = gapTo(edge, past);
			return Number.isFinite(gap) && gap >= 2 * LEVEL_LABEL_GAP ? [edge + (past * gap) / 2] : [];
		});
	};
	return {
		level: labels.flatMap((label) => besideOne(label, "horizontal")),
		upright: labels.flatMap((label) => besideOne(label, "vertical")),
	};
}

/**
 * The cheapest way between free stretches of two shapes' sides that is clear of every other shape
 * and line and `isClear`, if there is one. It costs less than a route it is to be drawn `insteadOf`.
 */
export function routeOnFreePorts(
	ends: Ends,
	around: Surroundings,
	isClear: (route: Route) => boolean,
	insteadOf?: Route,
	endRun = RINGED_STUB,
	extraLanes: Lanes = { level: [], upright: [] },
): Route | undefined {
	const boxes = avoidable(around.boxes, ends);
	const nearby = {
		boxes: boxes.map((shape) => ({ shape, ...grown(shape, CROWDED) })),
		others: new RunsByPlace([...around.lines.values()].flatMap(({ runs }) => runs)),
	};
	const drawnRound = [...around.lines.values()].flatMap(({ points }) =>
		points.map((point) => ({ ...point, height: 0, width: 0 })),
	);
	const every = [
		lanesPast(ends, RINGED_STUB),
		lanesPast(ends, RINGED_STUB + CROWDED),
		lanesBetween(ends),
		lanesPast([...ends, ...boxes, ...drawnRound]),
		extraLanes,
	];
	const lanes = {
		level: every.flatMap(({ level }) => level),
		upright: every.flatMap(({ upright }) => upright),
	};
	const [leaving, arriving] = ends.map((end) =>
		SIDES.flatMap((side) =>
			freePorts(end, side, around.lines).map((at) => ({
				at,
				point: outlinePoint(end, side, at),
				side,
			})),
		),
	) as [Door[], Door[]];
	const pairs = leaving
		.flatMap((from) => arriving.flatMap((to) => [{ from, to }, ...straightened(ends, from, to)]))
		.map(({ from, to }) => ({
			from,
			least: Math.abs(from.point.x - to.point.x) + Math.abs(from.point.y - to.point.y),
			to,
		}))
		.toSorted((a, b) => a.least - b.least);
	const priced = (points: Route, limit: number) => {
		const line = lineOf(points);
		const drawn = costToDraw(points) + crossings(line, around.lines) * HUGGING;
		return withMeetings(drawn, line, nearby.boxes, nearby.others, MEETING, limit);
	};
	const limit = insteadOf ? priced(insteadOf, Number.POSITIVE_INFINITY) : Number.POSITIVE_INFINITY;
	let best: Priced = { cost: limit, points: [] };
	for (const { from, least, to } of pairs) {
		if (least + 2 * POINT_COST > best.cost) break;
		const doors = { arriving: [to.side], leaving: [from.side], ports: [from.at, to.at] } as const;
		for (const points of squareRoutes(ends, doors, lanes, best.cost, endRun)) {
			if (costToDraw(points) >= best.cost || doublesBack(points)) continue;
			const line = lineOf(points);
			const cost = priced(points, best.cost);
			if (cost >= best.cost || isFoldedOnItself(points) || entersEitherBox(line, ends)) continue;
			if (crossings(line, new Map([["", line]])) > 0) continue;
			if (obstruction(line, { ...around, boxes }) > 0) continue;
			if (isClear(points)) best = { cost, points };
		}
	}
	return best.points.length > 0 ? best.points : undefined;
}

/** How far the runs of two lines stay from each other. */
const roomBetween = (line: Line) => (other: Line) => {
	const spanOf = ({ max, min, orientation, staticCoordinate: at }: AxisAlignedSegment) =>
		orientation === "vertical" ? { x: [at, at], y: [min, max] } : { x: [min, max], y: [at, at] };
	const apart = ([from, to]: number[], [start, end]: number[]) =>
		Math.max(0, start! - to!, from! - end!);
	return Math.min(
		...line.runs
			.map(spanOf)
			.flatMap((run) =>
				other.runs
					.map(spanOf)
					.map((beside) => Math.hypot(apart(run.x, beside.x), apart(run.y, beside.y))),
			),
	);
};
/** Space beside a line past which more makes it no clearer. */
const ROOMY = 20;

/** The sides two shapes can face each other with. */
const FACING = [
	["left", "right"],
	["right", "left"],
	["top", "bottom"],
	["bottom", "top"],
] as const;
/** From a line in a gap between two shapes to either of them. */
const BESIDE_SHAPES = 12;
/** The shortest run of a folded route beside the turn in its middle, which keeps a ring off that. */
const FOLDED_LEG = 20;

/**
 * An S in the gap between two shapes too close for any other way, with end runs of at least
 * `shortestRun`. Its legs run along the gap, each nearer the shape it does not end at.
 */
export function foldedRoute(
	ends: Ends,
	around: Surroundings,
	shortestRun: number,
	isClear: (route: Route) => boolean,
): Route | undefined {
	const [source, target] = ends;
	const boxes = avoidable(around.boxes, ends);
	const folded = FACING.flatMap(([leaving, arriving]) => {
		const [from, to] = [outlinePoint(source, leaving, 0), outlinePoint(target, arriving, 0)];
		const outward = OUTWARD[leaving];
		const gap = (to.x - from.x) * outward.x + (to.y - from.y) * outward.y;
		const run = gap - BESIDE_SHAPES;
		if (run < shortestRun - 0.01 || run > 2 * shortestRun) return [];
		const along = isUpright(leaving) ? "x" : "y";
		const turnAt = (point: CanvasPoint, side: CanvasSide) => ({
			x: point.x + OUTWARD[side].x * run,
			y: point.y + OUTWARD[side].y * run,
		});
		return freePorts(source, leaving, around.lines, foldedParts).flatMap((leavingAt) =>
			freePorts(target, arriving, around.lines, foldedParts).flatMap((arrivingAt) => {
				const start = outlinePoint(source, leaving, leavingAt);
				const end = outlinePoint(target, arriving, arrivingAt);
				if (Math.abs(start[along] - end[along]) < 2 * FOLDED_LEG) return [];
				const [out, into] = [turnAt(start, leaving), turnAt(end, arriving)];
				const middle = (start[along] + end[along]) / 2;
				const turn = (at: CanvasPoint) => ({ ...at, [along]: middle });
				return [[start, out, turn(out), turn(into), into, end]];
			}),
		);
	}).filter((points) => obstruction(lineOf(points), { ...around, boxes }) === 0 && isClear(points));
	const lines = [...around.lines.values()];
	const roomBeside = (points: Route) => Math.min(ROOMY, ...lines.map(roomBetween(lineOf(points))));
	return folded
		.map((points) => ({ length: routeLength(points), points, room: roomBeside(points) }))
		.toSorted((a, b) => b.room - a.room || a.length - b.length)[0]?.points;
}

const NOTHING_AROUND: Surroundings = { boxes: [], lines: new Map() };

export const isSameRoute = (a: readonly CanvasPoint[], b: readonly CanvasPoint[]) =>
	a.length === b.length && a.every((point, index) => runLength(point, b[index]!) < 1);

/** The route a connector had, fitted to its shapes now and kept apart from a twin's. */
export function reattachedRoute(
	connector: Connector,
	before: Ends,
	after: Ends,
	around: Surroundings,
): Route {
	const kept = followedRoute(connector, before, after, NOTHING_AROUND, around);
	return [...around.lines.values()].some(({ points }) => isSameRoute(points, kept))
		? routeBetween(connector.curved, after, around)
		: kept;
}

/** Where a label sits by its route, whatever the label's size or the route's length. */
export interface LabelAnchor {
	readonly along: number;
	readonly fromEnd: boolean;
	/** The part of the label nearest the line: 0 its left or top, 0.5 its middle, 1 its right or bottom. */
	readonly holdAcross: number;
	readonly holdDown: number;
	/** From the line to that part of the label. */
	readonly offset: CanvasPoint;
	readonly upright: boolean;
}

interface LabelSize {
	readonly height: number;
	readonly width: number;
}

/** The place on a route closest to a point, by its distance from the route's start. */
export function nearestOnRoute(route: Route, label: CanvasPoint) {
	let walked = 0;
	let best: { along: number; gap: number; offset: CanvasPoint; upright: boolean } | undefined;
	for (const [index, to] of route.slice(1).entries()) {
		const from = route[index]!;
		const [dx, dy] = [to.x - from.x, to.y - from.y];
		const length = Math.hypot(dx, dy);
		const share = Math.min(
			1,
			Math.max(0, ((label.x - from.x) * dx + (label.y - from.y) * dy) / (length * length || 1)),
		);
		const offset = { x: label.x - from.x - dx * share, y: label.y - from.y - dy * share };
		const gap = Math.hypot(offset.x, offset.y);
		if (!best || gap < best.gap)
			best = {
				along: walked + length * share,
				gap,
				offset,
				upright: Math.abs(dy) >= Math.abs(dx),
			};
		walked += length;
	}
	return { length: walked, ...(best ?? { along: 0, offset: { x: 0, y: 0 }, upright: false }) };
}

const ON_LINE = { farthest: 8, share: 1 / 6 } as const;

/** Whether a label was put on its line, not beside it: the line runs through the label's middle. */
export function isOnRoute(route: Route, label: Box): boolean {
	const { offset } = nearestOnRoute(route, middleOfBox(label));
	const isCentred = (off: number, size: number) =>
		Math.abs(off) <= Math.min(ON_LINE.farthest, size * ON_LINE.share);
	return isCentred(offset.x, label.width) && isCentred(offset.y, label.height);
}

const heldPart = (off: number, size: number) => (off >= size / 2 ? 0 : off <= -size / 2 ? 1 : 0.5);

function anchorFrom(
	{ along, length, offset, upright }: ReturnType<typeof nearestOnRoute>,
	label: Box,
): LabelAnchor {
	const fromEnd = along > length / 2;
	const holdAcross = heldPart(offset.x, label.width);
	const holdDown = heldPart(offset.y, label.height);
	return {
		along: fromEnd ? length - along : along,
		fromEnd,
		holdAcross,
		holdDown,
		offset: {
			x: offset.x + (holdAcross - 0.5) * label.width,
			y: offset.y + (holdDown - 0.5) * label.height,
		},
		upright,
	};
}

export const labelAnchor = (route: Route, label: Box): LabelAnchor =>
	anchorFrom(nearestOnRoute(route, middleOfBox(label)), label);

/** Where a label sits by one point of its route, even when another part of the route is closer. */
export function labelAnchorAt(route: Route, point: CanvasPoint, label: Box): LabelAnchor {
	const { x, y } = middleOfBox(label);
	const offset = { x: x - point.x, y: y - point.y };
	return anchorFrom({ ...nearestOnRoute(route, point), offset }, label);
}

export function pointAlong(route: readonly CanvasPoint[], distance: number) {
	let left = distance;
	for (const [index, to] of route.slice(1).entries()) {
		const from = route[index]!;
		const length = runLength(from, to);
		if (left > length && index < route.length - 2) {
			left -= length;
			continue;
		}
		const share = Math.min(1, left / (length || 1));
		return {
			toward: { x: (to.x - from.x) / (length || 1), y: (to.y - from.y) / (length || 1) },
			point: { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share },
			upright: Math.abs(to.y - from.y) >= Math.abs(to.x - from.x),
		};
	}
	return { point: route[0]!, toward: { x: 1, y: 0 }, upright: false };
}

/** The middle of a label right of an upright line or above a level one, `sidestep` farther off than usual. */
export const besideRoute = (
	point: CanvasPoint,
	upright: boolean,
	{ height, width }: LabelSize,
	sidestep: number,
): CanvasPoint =>
	upright
		? { x: point.x + UPRIGHT_LABEL_GAP + sidestep + width / 2, y: point.y }
		: { x: point.x, y: point.y - LEVEL_LABEL_GAP - sidestep - height / 2 };

/** The middle of a label of this size, as far along the route as its anchor and on the same side. */
export function anchoredOnRoute(route: Route, anchor: LabelAnchor, size: LabelSize): CanvasPoint {
	const { along, fromEnd, holdAcross, holdDown, offset } = anchor;
	const { point, upright } = pointAlong(fromEnd ? route.toReversed() : route, along);
	const isCentred = holdAcross === 0.5 && holdDown === 0.5;
	return upright === anchor.upright || isCentred
		? {
				x: point.x + offset.x - (holdAcross - 0.5) * size.width,
				y: point.y + offset.y - (holdDown - 0.5) * size.height,
			}
		: besideRoute(point, upright, size, 0);
}

/** How far a label may reach along the line there: the length of a level run, and no limit beside an upright one. */
export function roomAlong(route: Route, distance: number): number {
	let walked = 0;
	for (const [index, to] of route.slice(1).entries()) {
		const from = route[index]!;
		const length = runLength(from, to);
		walked += length;
		if (walked < distance && index < route.length - 2) continue;
		return Math.abs(to.y - from.y) >= Math.abs(to.x - from.x) ? Number.POSITIVE_INFINITY : length;
	}
	return Number.POSITIVE_INFINITY;
}

export const middleOfRoute = (route: Route) => pointAlong(route, routeLength(route) / 2);
