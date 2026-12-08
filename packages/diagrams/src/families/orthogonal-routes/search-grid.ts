import { Queue } from "./search-queue";
import type {
	RouteBox,
	RouteDirection,
	RouteObstacle,
	RoutePoint,
	RoutePort,
	RouteRequest,
	RouteSegment,
} from "./route-types";

/** A route leaves its source straight for this long, and enters its target straight from its port's approach. */
export const ROUTE_LEAD = 8;
/** Side entries run this far; the arrowhead takes half. */
export const ROUTE_APPROACH = 16;
/** Top and bottom entries run this far, from the gutter above or below. */
export const ROUTE_VERTICAL_APPROACH = 12;

/** How far a route runs straight into a port before it. */
export function routeApproach(direction: RouteDirection): number {
	return direction % 2 === 0 ? ROUTE_APPROACH : ROUTE_VERTICAL_APPROACH;
}
/** Parallel runs of different routes stay at least this far apart. */
export const ROUTE_SEPARATION = 5;
const BEND_COST = 24;
/** Each pixel a route runs back behind its source's start costs this much more. */
const BEHIND_COST = 4;
/** Runs within this distance of an unrelated parallel route cost extra per pixel beside it. */
const BESIDE_DISTANCE = 12;
const BESIDE_COST = 2;
/**
 * A turn after a run shorter than this, other than the first, reads as a kink: a step or hook
 * rather than an elbow. It costs extra, so routes take a plain elbow where one exists.
 */
export const KINK_LENGTH = 28;
export const KINK_COST = 40;
/** Runs this close along a bar's top or bottom edge read as tracing it, and cost extra per pixel. */
const EDGE_DISTANCE = 7;
const EDGE_COST = 2;
/**
 * Runs beside a bar's end read as tracing it closer than this, about half a bar height: they cost
 * SIDE_COST per pixel of the bar's height they pass, more than the run a route rounding a bar adds
 * to clear it this far.
 */
export const SIDE_DISTANCE = 15;
const SIDE_COST = 1;
/** Crossing another route while heading back left costs this many times more. */
const BACK_CROSSING_FACTOR = 8;
/** Crossing another route's last run, which leads the eye into its arrowhead, counts this many times. */
const LAST_RUN_CROSSING_FACTOR = 4;
const FAR_COLUMNS = [0, 6, 12, 18, 24, 30];
/** Obstacles a run could touch: those near the window, which holds every column and lane but the far ones. */
const WINDOW_REACH = 8 + FAR_COLUMNS.at(-1)! + 2 * ROUTE_SEPARATION;

export const DX = [1, 0, -1, 0] as const;
export const DY = [0, 1, 0, -1] as const;

function step(point: RoutePoint, direction: RouteDirection, length: number): RoutePoint {
	return { x: point.x + DX[direction] * length, y: point.y + DY[direction] * length };
}

function sortedUnique(values: readonly number[]): number[] {
	const sorted = values.map((value) => Math.round(value * 100) / 100).toSorted((a, b) => a - b);
	return sorted.filter((value, index) => index === 0 || value - sorted[index - 1]! > 0.01);
}

/** Whether a run at a fixed height or column enters an obstacle's cleared box. */
function blocksRun(
	obstacle: RouteObstacle,
	low: number,
	high: number,
	runHorizontal: boolean,
): boolean {
	const { box } = obstacle;
	if (obstacle.parallel && box.right - box.left >= box.bottom - box.top !== runHorizontal)
		return false;
	const clear = Math.max(0, obstacle.clearance - 0.01);
	const side = Math.max(0, (obstacle.sideClearance ?? obstacle.clearance) - 0.01);
	return runHorizontal
		? Math.min(high, box.right + side) - Math.max(low, box.left - side) > 0.01
		: Math.min(high, box.bottom + clear) - Math.max(low, box.top - clear) > 0.01;
}

/** Obstacles whose cleared box spans a line strictly: only they can block runs along it. */
function obstaclesOn(obstacles: readonly RouteObstacle[], at: number, runHorizontal: boolean) {
	return obstacles.filter(({ box, clearance, sideClearance }) => {
		const clear = Math.max(0, clearance - 0.01);
		const side = Math.max(0, (sideClearance ?? clearance) - 0.01);
		return runHorizontal
			? at > box.top - clear && at < box.bottom + clear
			: at > box.left - side && at < box.right + side;
	});
}

export function blocksSegment(obstacle: RouteObstacle, from: RoutePoint, to: RoutePoint): boolean {
	const runHorizontal = Math.abs(from.y - to.y) < 0.01;
	const at = runHorizontal ? from.y : from.x;
	if (obstaclesOn([obstacle], at, runHorizontal).length === 0) return false;
	const low = runHorizontal ? Math.min(from.x, to.x) : Math.min(from.y, to.y);
	const high = runHorizontal ? Math.max(from.x, to.x) : Math.max(from.y, to.y);
	return blocksRun(obstacle, low, high, runHorizontal);
}

function horizontal(segment: RouteSegment): boolean {
	return Math.abs(segment.from.y - segment.to.y) < 0.01;
}

/** Whether a run lies along an earlier route closer than the separation. */
export function alongside(
	from: RoutePoint,
	to: RoutePoint,
	segment: RouteSegment,
	separation = ROUTE_SEPARATION,
): boolean {
	const runHorizontal = Math.abs(from.y - to.y) < 0.01;
	if (runHorizontal !== horizontal(segment)) return false;
	const offset = runHorizontal
		? Math.abs(from.y - segment.from.y)
		: Math.abs(from.x - segment.from.x);
	if (offset >= separation) return false;
	const [low, high] = runHorizontal
		? [Math.min(from.x, to.x), Math.max(from.x, to.x)]
		: [Math.min(from.y, to.y), Math.max(from.y, to.y)];
	const [otherLow, otherHigh] = runHorizontal
		? [Math.min(segment.from.x, segment.to.x), Math.max(segment.from.x, segment.to.x)]
		: [Math.min(segment.from.y, segment.to.y), Math.max(segment.from.y, segment.to.y)];
	return Math.min(high, otherHigh) - Math.max(low, otherLow) > -separation;
}

/** Whether a run lies on the same line as a segment. */
export function collinear(from: RoutePoint, to: RoutePoint, segment?: RouteSegment): boolean {
	if (!segment) return false;
	const runHorizontal = Math.abs(from.y - to.y) < 0.01;
	if (runHorizontal !== horizontal(segment)) return false;
	return runHorizontal
		? Math.abs(from.y - segment.from.y) < 0.01
		: Math.abs(from.x - segment.from.x) < 0.01;
}

function crosses(from: RoutePoint, to: RoutePoint, segment: RouteSegment): boolean {
	const runHorizontal = Math.abs(from.y - to.y) < 0.01;
	if (runHorizontal === horizontal(segment)) return false;
	const [h0, h1, v0, v1] = runHorizontal
		? [from, to, segment.from, segment.to]
		: [segment.from, segment.to, from, to];
	const x = v0.x;
	const y = h0.y;
	return (
		x > Math.min(h0.x, h1.x) + 0.01 &&
		x < Math.max(h0.x, h1.x) - 0.01 &&
		y > Math.min(v0.y, v1.y) + 0.01 &&
		y < Math.max(v0.y, v1.y) - 0.01
	);
}

function simplify(points: readonly RoutePoint[]): RoutePoint[] {
	const kept: RoutePoint[] = [];
	for (const point of points) {
		const last = kept.at(-1);
		if (last && Math.abs(last.x - point.x) < 0.01 && Math.abs(last.y - point.y) < 0.01) continue;
		const before = kept.at(-2);
		if (
			before &&
			last &&
			((Math.abs(before.x - last.x) < 0.01 && Math.abs(last.x - point.x) < 0.01) ||
				(Math.abs(before.y - last.y) < 0.01 && Math.abs(last.y - point.y) < 0.01))
		)
			kept[kept.length - 1] = point;
		else kept.push(point);
	}
	return kept;
}

export interface SearchWindow {
	readonly left: number;
	readonly right: number;
	readonly top: number;
	readonly bottom: number;
}

/** How a search may route: the gap between parallel runs, where runs may go, and what going back costs. */
export interface Packing {
	readonly separation: number;
	readonly lanes: readonly number[];
	/** Extra columns between obstacle edges, as fractions of each gap. */
	readonly splits: readonly number[];
	readonly crossingCost: number;
	/** Each pixel of a run left of this x costs BEHIND_COST more. */
	readonly behind?: number;
}

/**
 * Arrays every search shares, grown as needed. An entry counts only while stamped with the
 * current search's or grid's epoch, so neither starts by clearing them.
 */
const scratch = {
	best: new Float64Array(0),
	previous: new Int32Array(0),
	stamp: new Int32Array(0),
	epoch: 0,
	steps: new Float64Array(0),
	stepStamp: new Int32Array(0),
	estimates: new Float64Array(0),
	estimateStamp: new Int32Array(0),
	gridEpoch: 0,
};

/** Fresh costs and back-links for one search over a grid's states. */
function stateScratch(states: number) {
	if (scratch.stamp.length < states) {
		scratch.best = new Float64Array(states);
		scratch.previous = new Int32Array(states);
		scratch.stamp = new Int32Array(states);
	}
	if (scratch.epoch >= 2 ** 30) {
		scratch.stamp.fill(0);
		scratch.epoch = 0;
	}
	scratch.epoch += 1;
	return scratch;
}

/** Fresh step costs and estimates for one grid's steps. */
function gridScratch(steps: number) {
	if (scratch.stepStamp.length < steps) {
		scratch.steps = new Float64Array(steps);
		scratch.stepStamp = new Int32Array(steps);
		scratch.estimates = new Float64Array(steps);
		scratch.estimateStamp = new Int32Array(steps);
	}
	if (scratch.gridEpoch >= 2 ** 30) {
		scratch.stepStamp.fill(0);
		scratch.estimateStamp.fill(0);
		scratch.gridEpoch = 0;
	}
	scratch.gridEpoch += 1;
	return scratch;
}

/** Obstacles and earlier routes on one line of the grid: only they can block or cross runs along it. */
interface SearchLine {
	readonly obstacles: RouteObstacle[];
	readonly routed: RouteSegment[];
	readonly beside: RouteSegment[];
	/** Bars a line runs close along, or beside the ends of. */
	readonly edges: RouteBox[];
}

/**
 * The grid of columns and lanes a route may take within a window, with what blocks or costs
 * each step along it, ready for searches over it. Searches over one grid share its step costs.
 */
export interface SearchGrid {
	readonly request: RouteRequest;
	readonly separation: number;
	readonly crossingCost: number;
	readonly behind: number | undefined;
	readonly pastTrunk: ReadonlyMap<RouteObstacle, RouteSegment>;
	readonly inWindow: readonly RouteObstacle[];
	readonly leads: readonly RoutePoint[];
	readonly xs: readonly number[];
	readonly ys: readonly number[];
	readonly width: number;
	readonly height: number;
	readonly columnIndex: ReadonlyMap<number, number>;
	readonly rowIndex: ReadonlyMap<number, number>;
	readonly points: RoutePoint[];
	readonly levelRoutes: readonly RouteSegment[];
	readonly uprightRoutes: readonly RouteSegment[];
	readonly nearEdges: readonly RouteBox[];
	readonly nearSides: readonly RouteBox[];
	readonly rowLines: Map<number, SearchLine>;
	readonly columnLines: Map<number, SearchLine>;
	readonly finishCosts: readonly number[];
	readonly approachXs: Float64Array;
	readonly approachYs: Float64Array;
	readonly steps: Float64Array;
	readonly stepStamp: Int32Array;
	readonly estimates: Float64Array;
	readonly estimateStamp: Int32Array;
	readonly gridEpoch: number;
	readonly finishes: Map<number, RoutePort[]>;
	/** The cheapest finish straight on from each node and heading. */
	readonly straightFinish: Map<number, number>;
}

export function prepareSearch(
	request: RouteRequest,
	window: SearchWindow,
	packing: Packing,
): SearchGrid {
	const pastTrunk = request.pastTrunk ?? new Map<RouteObstacle, RouteSegment>();
	const leads = request.sources.map((port) => step(port, port.direction, port.lead ?? ROUTE_LEAD));
	const approaches = request.targets.map((port) =>
		step(port, ((port.direction + 2) % 4) as RouteDirection, routeApproach(port.direction)),
	);
	const portPoints = [...request.sources, ...request.targets, ...leads, ...approaches];
	const inWindow = obstaclesNear([...request.obstacles, ...pastTrunk.keys()], window);
	const xs = gridColumns(request, window, packing, inWindow, portPoints);
	const ys = gridRows(request, window, packing, portPoints);
	const { steps, stepStamp, estimates, estimateStamp, gridEpoch } = gridScratch(
		xs.length * ys.length * 4,
	);
	const grid: SearchGrid = {
		request,
		separation: packing.separation,
		crossingCost: packing.crossingCost,
		behind: packing.behind,
		pastTrunk,
		inWindow,
		leads,
		xs,
		ys,
		width: xs.length,
		height: ys.length,
		columnIndex: new Map(xs.map((x, index) => [x, index])),
		rowIndex: new Map(ys.map((y, index) => [y, index])),
		points: [],
		...routesNear(request.routed, window),
		...barsNear(request, window),
		rowLines: new Map(),
		columnLines: new Map(),
		// Each approach also costs its port's preference and its straight run in, which no route avoids.
		finishCosts: request.targets.map((port) => port.cost + routeApproach(port.direction)),
		approachXs: Float64Array.from(approaches, (approach) => approach.x),
		approachYs: Float64Array.from(approaches, (approach) => approach.y),
		steps,
		stepStamp,
		estimates,
		estimateStamp,
		gridEpoch,
		finishes: new Map(),
		straightFinish: new Map(),
	};
	addFinishes(grid, approaches);
	return grid;
}

function obstaclesNear(
	obstacles: readonly RouteObstacle[],
	window: SearchWindow,
): readonly RouteObstacle[] {
	return obstacles.filter(
		({ box }) =>
			box.right >= window.left - WINDOW_REACH &&
			box.left <= window.right + WINDOW_REACH &&
			box.bottom >= window.top - WINDOW_REACH &&
			box.top <= window.bottom + WINDOW_REACH,
	);
}

function gridColumns(
	request: RouteRequest,
	window: SearchWindow,
	packing: Packing,
	inWindow: readonly RouteObstacle[],
	portPoints: readonly RoutePoint[],
): number[] {
	const edges = [
		...inWindow
			.filter(({ box }) => box.bottom >= window.top && box.top <= window.bottom)
			.flatMap(({ box, clearance, sideClearance }) => [
				box.left - Math.max(sideClearance ?? clearance, ROUTE_SEPARATION),
				box.right + Math.max(sideClearance ?? clearance, ROUTE_SEPARATION),
			]),
		// And where a route clears the end of a bar it passes by SIDE_DISTANCE.
		...(request.besides ?? [])
			.filter((box) => box.bottom >= window.top && box.top <= window.bottom)
			.flatMap((box) => [box.left - SIDE_DISTANCE, box.right + SIDE_DISTANCE]),
	].filter((x) => x >= window.left && x <= window.right);
	// Several columns past everything in the window, so detours around it never queue for one.
	const portXs = portPoints.map((point) => point.x);
	const farLeft = Math.max(window.left, Math.min(...portXs, ...edges)) - 8;
	const farRight = Math.min(window.right, Math.max(...portXs, ...edges)) + 8;
	const columns = sortedUnique([
		...portXs,
		...edges,
		...FAR_COLUMNS.flatMap((offset) => [farLeft - offset, farRight + offset]),
	]);
	// Columns between obstacle edges give routes room to pass beside earlier ones.
	return sortedUnique([
		...columns,
		...columns.slice(1).flatMap((x, index) => {
			const before = columns[index]!;
			return x - before > 4 * packing.separation
				? packing.splits.map((split) => before + (x - before) * split)
				: [];
		}),
	]);
}

function gridRows(
	request: RouteRequest,
	window: SearchWindow,
	packing: Packing,
	portPoints: readonly RoutePoint[],
): number[] {
	return sortedUnique([
		...portPoints.map((point) => point.y),
		...packing.lanes.filter((y) => y >= window.top && y <= window.bottom),
	]).filter((y) => y >= request.top && y <= request.bottom);
}

/**
 * Only obstacles and earlier routes on a line can block or cross runs along it; each line's
 * share is gathered the first time the search reaches it, from the routes near the window.
 */
function routesNear(routed: readonly RouteSegment[], window: SearchWindow) {
	const reachRoutes = WINDOW_REACH + BESIDE_DISTANCE;
	const nearRoutes = routed.filter(
		(segment) =>
			Math.max(segment.from.x, segment.to.x) >= window.left - reachRoutes &&
			Math.min(segment.from.x, segment.to.x) <= window.right + reachRoutes &&
			Math.max(segment.from.y, segment.to.y) >= window.top - reachRoutes &&
			Math.min(segment.from.y, segment.to.y) <= window.bottom + reachRoutes,
	);
	return {
		levelRoutes: nearRoutes.filter(horizontal),
		uprightRoutes: nearRoutes.filter((segment) => !horizontal(segment)),
	};
}

function barsNear(request: RouteRequest, window: SearchWindow) {
	return {
		nearEdges: (request.edges ?? []).filter(
			(box) =>
				box.right >= window.left &&
				box.left <= window.right &&
				box.bottom >= window.top - EDGE_DISTANCE &&
				box.top <= window.bottom + EDGE_DISTANCE,
		),
		nearSides: (request.sides ?? []).filter(
			(box) =>
				box.right >= window.left - SIDE_DISTANCE &&
				box.left <= window.right + SIDE_DISTANCE &&
				box.bottom >= window.top &&
				box.top <= window.bottom,
		),
	};
}

function gridKey(grid: SearchGrid, point: RoutePoint): number | undefined {
	const x = grid.columnIndex.get(Math.round(point.x * 100) / 100);
	const y = grid.rowIndex.get(Math.round(point.y * 100) / 100);
	return x === undefined || y === undefined ? undefined : y * grid.xs.length + x;
}

function gridPoint(grid: SearchGrid, node: number): RoutePoint {
	return (grid.points[node] ??= {
		x: grid.xs[node % grid.xs.length]!,
		y: grid.ys[Math.floor(node / grid.xs.length)]!,
	});
}

function onLine(grid: SearchGrid, at: number, runHorizontal: boolean): SearchLine {
	const cache = runHorizontal ? grid.rowLines : grid.columnLines;
	let found = cache.get(at);
	if (!found) {
		const { separation, request } = grid;
		const [parallel, across] = runHorizontal
			? [grid.levelRoutes, grid.uprightRoutes]
			: [grid.uprightRoutes, grid.levelRoutes];
		const offset = (segment: RouteSegment) =>
			Math.abs(runHorizontal ? segment.from.y - at : segment.from.x - at);
		found = {
			obstacles: obstaclesOn(grid.inWindow, at, runHorizontal),
			routed: [
				...parallel.filter((segment) => offset(segment) < separation),
				...across.filter((segment) =>
					runHorizontal
						? at > Math.min(segment.from.y, segment.to.y) &&
							at < Math.max(segment.from.y, segment.to.y)
						: at > Math.min(segment.from.x, segment.to.x) &&
							at < Math.max(segment.from.x, segment.to.x),
				),
			],
			beside: parallel.filter(
				(segment) => offset(segment) < BESIDE_DISTANCE && !request.kin?.has(segment),
			),
			edges: runHorizontal
				? grid.nearEdges.filter(
						(box) =>
							(at <= box.top && box.top - at < EDGE_DISTANCE) ||
							(at >= box.bottom && at - box.bottom < EDGE_DISTANCE),
					)
				: grid.nearSides.filter(
						(box) =>
							(at <= box.left && box.left - at < SIDE_DISTANCE - 0.01) ||
							(at >= box.right && at - box.right < SIDE_DISTANCE - 0.01),
					),
		};
		cache.set(at, found);
	}
	return found;
}

/** The line a run lies on. */
function lineOf(grid: SearchGrid, from: RoutePoint, to: RoutePoint): SearchLine {
	const runHorizontal = Math.abs(from.y - to.y) < 0.01;
	return onLine(grid, runHorizontal ? from.y : from.x, runHorizontal);
}

/**
 * Whether a run is clear of every obstacle and of runs of earlier routes. A run on the route's
 * first, its trunk, may lie along its siblings' trunks and pass the keep-outs past them.
 */
function runIsFree(
	grid: SearchGrid,
	from: RoutePoint,
	to: RoutePoint,
	port = false,
	trunk = false,
	line = lineOf(grid, from, to),
): boolean {
	const { request, pastTrunk } = grid;
	const runHorizontal = Math.abs(from.y - to.y) < 0.01;
	const low = runHorizontal ? Math.min(from.x, to.x) : Math.min(from.y, to.y);
	const high = runHorizontal ? Math.max(from.x, to.x) : Math.max(from.y, to.y);
	if (
		line.obstacles.some(
			(obstacle) =>
				!(port && obstacle.own) &&
				!(trunk && collinear(from, to, pastTrunk.get(obstacle))) &&
				blocksRun(obstacle, low, high, runHorizontal),
		)
	)
		return false;
	return !line.routed.some(
		(segment) =>
			!(trunk && request.trunks?.has(segment)) &&
			!(port && request.joins?.has(segment)) &&
			alongside(from, to, segment, grid.separation),
	);
}

/** How far a run lies close along a bar's top or bottom edge, or beside one of its ends. */
function edgeLength(from: RoutePoint, to: RoutePoint, line: SearchLine): number {
	if (line.edges.length === 0) return 0;
	const runHorizontal = Math.abs(from.y - to.y) < 0.01;
	const low = runHorizontal ? Math.min(from.x, to.x) : Math.min(from.y, to.y);
	const high = runHorizontal ? Math.max(from.x, to.x) : Math.max(from.y, to.y);
	let length = 0;
	for (const box of line.edges)
		length += runHorizontal
			? Math.max(0, Math.min(high, box.right) - Math.max(low, box.left))
			: Math.max(0, Math.min(high, box.bottom) - Math.max(low, box.top));
	return length;
}

function crossingCount(
	grid: SearchGrid,
	from: RoutePoint,
	to: RoutePoint,
	line: SearchLine,
): number {
	let count = 0;
	for (const segment of line.routed)
		if (crosses(from, to, segment))
			count += grid.request.lastRuns?.has(segment) ? LAST_RUN_CROSSING_FACTOR : 1;
	return count;
}

/** How far a run lies beside unrelated routes. */
function besideLength(from: RoutePoint, to: RoutePoint, line: SearchLine): number {
	if (line.beside.length === 0) return 0;
	const runHorizontal = Math.abs(from.y - to.y) < 0.01;
	const low = runHorizontal ? Math.min(from.x, to.x) : Math.min(from.y, to.y);
	const high = runHorizontal ? Math.max(from.x, to.x) : Math.max(from.y, to.y);
	let length = 0;
	for (const segment of line.beside) {
		const [otherLow, otherHigh] = runHorizontal
			? [Math.min(segment.from.x, segment.to.x), Math.max(segment.from.x, segment.to.x)]
			: [Math.min(segment.from.y, segment.to.y), Math.max(segment.from.y, segment.to.y)];
		length += Math.max(0, Math.min(high, otherHigh) - Math.max(low, otherLow));
	}
	return length;
}

/** Going back behind the source costs extra on top of length. */
function behindCost(grid: SearchGrid, from: RoutePoint, to: RoutePoint): number {
	const { behind } = grid;
	return behind === undefined
		? 0
		: BEHIND_COST * Math.max(0, Math.min(behind, Math.max(from.x, to.x)) - Math.min(from.x, to.x));
}

/**
 * A* toward the nearest approach: its Manhattan distance, plus a bend for each turn any route
 * from this heading must make to reach it, never overestimates.
 */
function remainingCost(grid: SearchGrid, x: number, y: number, heading: RouteDirection): number {
	const { approachXs, approachYs, finishCosts } = grid;
	let nearest = Infinity;
	for (let index = 0; index < approachXs.length; index += 1) {
		const dx = approachXs[index]! - x;
		const dy = approachYs[index]! - y;
		const ahead = dx * DX[heading] + dy * DY[heading];
		const aside = Math.abs(dx * DY[heading]) + Math.abs(dy * DX[heading]);
		const turns = aside < 0.01 ? (ahead > -0.01 ? 0 : 2) : ahead > -0.01 ? 1 : 2;
		const estimate = Math.abs(dx) + Math.abs(dy) + turns * BEND_COST + finishCosts[index]!;
		if (estimate < nearest) nearest = estimate;
	}
	return nearest;
}

function addFinishes(grid: SearchGrid, approaches: readonly RoutePoint[]): void {
	const { finishes, straightFinish, finishCosts } = grid;
	grid.request.targets.forEach((port, index) => {
		const approach = approaches[index]!;
		const node = gridKey(grid, approach);
		if (node === undefined || !runIsFree(grid, approach, port, true)) return;
		finishes.set(node, [...(finishes.get(node) ?? []), port]);
		const id = node * 4 + port.direction;
		straightFinish.set(id, Math.min(straightFinish.get(id) ?? Infinity, finishCosts[index]!));
	});
}

/** The estimate from a node and heading, worked out once per grid. */
function estimateAt(grid: SearchGrid, node: number, heading: RouteDirection): number {
	const { estimates, estimateStamp, gridEpoch, xs, ys } = grid;
	const at = node * 4 + heading;
	if (estimateStamp[at] !== gridEpoch) {
		estimateStamp[at] = gridEpoch;
		estimates[at] = remainingCost(
			grid,
			xs[node % xs.length]!,
			ys[Math.floor(node / xs.length)]!,
			heading,
		);
	}
	return estimates[at]!;
}

/**
 * The cost of one step of a run from a node to the next, Infinity where the step is blocked.
 * Off the first run, each step's cost is worked out once per grid.
 */
function stepCost(
	grid: SearchGrid,
	node: number,
	next: number,
	heading: RouteDirection,
	trunk: boolean,
): number {
	const { steps, stepStamp, gridEpoch } = grid;
	const edge = node * 4 + heading;
	if (!trunk && stepStamp[edge] === gridEpoch) return steps[edge]!;
	const cost =
		stepCostOf(grid, gridPoint(grid, node), gridPoint(grid, next), heading, trunk) ?? Infinity;
	if (!trunk) {
		stepStamp[edge] = gridEpoch;
		steps[edge] = cost;
	}
	return cost;
}

function stepCostOf(
	grid: SearchGrid,
	point: RoutePoint,
	target: RoutePoint,
	heading: RouteDirection,
	trunk: boolean,
): number | undefined {
	const line = onLine(grid, heading % 2 === 0 ? point.y : point.x, heading % 2 === 0);
	if (!runIsFree(grid, point, target, false, trunk, line)) return undefined;
	// A run heading back left across another route reads as a loop through it.
	const crossingCost =
		heading === 2
			? grid.crossingCost * (grid.request.backCrossingFactor ?? BACK_CROSSING_FACTOR)
			: grid.crossingCost;
	return (
		Math.abs(target.x - point.x) +
		Math.abs(target.y - point.y) +
		behindCost(grid, point, target) +
		(heading % 2 === 0 ? EDGE_COST : SIDE_COST) * edgeLength(point, target, line) +
		(crossingCost ? crossingCount(grid, point, target, line) * crossingCost : 0) +
		BESIDE_COST * besideLength(point, target, line)
	);
}

/*
 * A state is a node, a heading and how the route came to be there: still on its first run,
 * which may share a trunk and turn freely; on a later run at least KINK_LENGTH long, which may
 * carry on or turn freely; or at the end of a shorter later run, which must turn there, paying
 * for the kink, or finish. A turn walks the new run node by node: each node short of
 * KINK_LENGTH ends a short run, and the first node past it carries on as a long one. So what a
 * route may do next depends on its state alone, and the search stays exact under kink costs.
 * Where kinks cost nothing, a turn steps one node onto a long run. Routes never reverse in place.
 */
const FIRST = 0;
const LONG = 1;
const SHORT = 2;

/** One A* search over a prepared grid: under kink costs or not, for routes cheaper than `ceiling`. */
interface SearchRun {
	readonly grid: SearchGrid;
	readonly kinks: boolean;
	readonly best: Float64Array;
	readonly previous: Int32Array;
	readonly stamp: Int32Array;
	readonly epoch: number;
	readonly queue: Queue;
	readonly startOf: Map<number, RoutePort>;
	found: { state: number; port: RoutePort } | undefined;
	/** The cheapest route so far, or the bound before one is found. */
	ceiling: number;
}

export function searchGrid(
	grid: SearchGrid,
	kinks: boolean,
	bound: number,
	limit: number,
): { readonly points?: RoutePoint[]; readonly cost?: number; readonly expansions: number } {
	const { best, previous, stamp, epoch } = stateScratch(grid.xs.length * grid.ys.length * 12);
	const run: SearchRun = {
		grid,
		kinks,
		best,
		previous,
		stamp,
		epoch,
		queue: new Queue(),
		startOf: new Map(),
		found: undefined,
		ceiling: bound,
	};
	const { queue } = run;
	startAtSources(run);
	let expansions = 0;
	while (queue.size > 0 && expansions++ < limit) {
		const current = queue.pop();
		const priority = queue.cost;
		const reached = queue.reached;
		if (priority >= run.ceiling) break;
		const cost = costOf(run, current);
		// A state reached again more cheaply since it was queued, or outdone at its node, is stale.
		if (reached > cost + 1e-6 || outdone(run, current, cost)) continue;
		expandState(run, current, cost);
	}
	if (!run.found) return { expansions };
	return { points: traceRoute(run, run.found), cost: run.ceiling, expansions };
}

function costOf(run: SearchRun, id: number): number {
	return run.stamp[id] === run.epoch ? run.best[id]! : Infinity;
}

/**
 * Whether a state is outdone at its node and heading: a first run may do all a later run may,
 * and a long run all a short one may without its kink, so either reached as cheaply makes it
 * redundant.
 */
function outdone(run: SearchRun, id: number, cost: number): boolean {
	const kind = id % 3;
	if (kind === FIRST) return false;
	const base = id - kind;
	// Unless it finishes straight on, a short run pays for its kink wherever it goes next.
	const kink = kind === SHORT && !run.grid.straightFinish.has(base / 3) ? KINK_COST : 0;
	return (
		costOf(run, base + FIRST) <= cost + kink + 1e-9 ||
		(kind === SHORT && costOf(run, base + LONG) <= cost + kink + 1e-9)
	);
}

function startAtSources(run: SearchRun): void {
	const { grid, stamp, best, previous, epoch, startOf, queue } = run;
	grid.request.sources.forEach((port, index) => {
		const lead = grid.leads[index]!;
		const node = gridKey(grid, lead);
		if (node === undefined || !runIsFree(grid, port, lead, true, true)) return;
		const id = (node * 4 + port.direction) * 3 + FIRST;
		const cost = port.cost + (port.lead ?? ROUTE_LEAD);
		if (cost < costOf(run, id)) {
			stamp[id] = epoch;
			best[id] = cost;
			previous[id] = -1;
			startOf.set(id, port);
			queue.push(cost + remainingCost(grid, lead.x, lead.y, port.direction), cost, id);
		}
	});
}

/** Queue a state reached at a cost, unless it was reached as cheaply before. */
function arrive(
	run: SearchRun,
	id: number,
	cost: number,
	from: number,
	node: number,
	heading: RouteDirection,
): void {
	if (cost >= costOf(run, id) - 1e-9 || outdone(run, id, cost)) return;
	let estimate = estimateAt(run.grid, node, heading);
	// A short run must turn, paying for its kink, unless it finishes straight on here.
	if (id % 3 === SHORT)
		estimate = Math.min(
			KINK_COST + estimate,
			run.grid.straightFinish.get(node * 4 + heading) ?? Infinity,
		);
	if (cost + estimate >= run.ceiling) return;
	run.stamp[id] = run.epoch;
	run.best[id] = cost;
	run.previous[id] = from;
	run.startOf.delete(id);
	run.queue.push(cost + estimate, cost, id);
}

function expandState(run: SearchRun, current: number, cost: number): void {
	const { grid } = run;
	const { xs, ys, width, height } = grid;
	const kind = current % 3;
	const node = Math.floor(current / 12);
	const direction = (Math.floor(current / 3) % 4) as RouteDirection;
	const column = node % width;
	const row = (node - column) / width;
	const x = xs[column]!;
	const y = ys[row]!;
	const kink = kind === SHORT ? KINK_COST : 0;
	for (const port of grid.finishes.get(node) ?? []) {
		if ((port.direction + 2) % 4 === direction) continue;
		const total =
			cost +
			port.cost +
			routeApproach(port.direction) +
			(port.direction === direction ? 0 : BEND_COST + kink);
		if (total < run.ceiling) {
			run.found = { state: current, port };
			run.ceiling = total;
		}
	}
	// Straight on, unless a short run ends here.
	const aheadColumn = column + DX[direction];
	const aheadRow = row + DY[direction];
	if (
		kind !== SHORT &&
		aheadColumn >= 0 &&
		aheadColumn < width &&
		aheadRow >= 0 &&
		aheadRow < height
	) {
		const ahead = aheadRow * width + aheadColumn;
		const id = (ahead * 4 + direction) * 3 + kind;
		const step = Math.abs(xs[aheadColumn]! - x) + Math.abs(ys[aheadRow]! - y);
		if (cost + step < costOf(run, id) - 1e-9) {
			const extra = stepCost(grid, node, ahead, direction, kind === FIRST);
			if (extra !== Infinity) arrive(run, id, cost + extra, current, ahead, direction);
		}
	}
	// A turn either way starts a later run: walk it to its first node past KINK_LENGTH.
	for (let turn = 1; turn <= 3; turn += 2) {
		const heading = ((direction + turn) % 4) as RouteDirection;
		let total = cost + BEND_COST + kink;
		let length = 0;
		let atColumn = column;
		let atRow = row;
		for (;;) {
			const nextColumn = atColumn + DX[heading];
			const nextRow = atRow + DY[heading];
			if (nextColumn < 0 || nextColumn >= width || nextRow < 0 || nextRow >= height) break;
			const step = Math.abs(xs[nextColumn]! - xs[atColumn]!) + Math.abs(ys[nextRow]! - ys[atRow]!);
			const next = nextRow * width + nextColumn;
			const base = (next * 4 + heading) * 3;
			// A run already reached here as cheaply on a first or long run goes no further this way.
			if (Math.min(costOf(run, base), costOf(run, base + LONG)) <= total + step + 1e-9) break;
			const extra = stepCost(grid, atRow * width + atColumn, next, heading, false);
			if (extra === Infinity) break;
			total += extra;
			length += step;
			atColumn = nextColumn;
			atRow = nextRow;
			const long = !run.kinks || length >= KINK_LENGTH;
			arrive(run, base + (long ? LONG : SHORT), total, current, next, heading);
			if (long) break;
		}
	}
}

function traceRoute(
	run: SearchRun,
	found: { readonly state: number; readonly port: RoutePort },
): RoutePoint[] {
	const path: RoutePoint[] = [found.port];
	let cursor = found.state;
	path.push(
		step(
			found.port,
			((found.port.direction + 2) % 4) as RouteDirection,
			routeApproach(found.port.direction),
		),
	);
	while (cursor >= 0) {
		path.push(gridPoint(run.grid, Math.floor(cursor / 12)));
		const start = run.startOf.get(cursor);
		if (start) {
			path.push(start);
			break;
		}
		cursor = run.previous[cursor]!;
	}
	return simplify(path.toReversed());
}
