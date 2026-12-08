import {
	ROUTE_SEPARATION,
	ROUTE_VERTICAL_APPROACH,
	SIDE_DISTANCE,
	collinear,
} from "../../../orthogonal-routes/search-grid";
import type { RoutePoint, RoutePort, RouteSegment } from "../../../orthogonal-routes/route-types";
import type { Box } from "../chart-plan";
import { BAR_SIDE_CLEARANCE } from "./corridor-route";
import { HEAD_CLEARANCE, routeDirection } from "./route-conflicts";

/** A bar's further side entries sit this far above and below its middle, and cost this much. */
export const SIDE_ENTRY_OFFSET = 7;
const SIDE_ENTRY_COST = 24;
/** Spacing of the fallback entries along a crowded successor's outline. */
const OUTLINE_STEP = 3;

/** How far into a bar its top and bottom entries sit. */
export const ENTRY_INSETS = [7, 19, 31];
/** How far back from a bar's end its bottom and top exits sit. */
export const EXIT_INSETS = [6, 16, 26];
/** A route out of a bar's right end may turn this soon to drop straight into a successor just past it. */
export const SHORT_LEAD = 3;
/** Bars narrower than this keep their right end closed: it sits beside their arrivals' arrowheads. */
export const RIGHT_EXIT_WIDTH = 8;
/** Exits in line with a successor's entries sit this close to the bar's end, at this cost. */
const ELBOW_EXIT_REACH = 32;
const ELBOW_EXIT_COST = 3;
/**
 * A route that turns once into a side entry runs this far into it: past the arrowhead's kept
 * clearance, so routes out of the same predecessor may pass its turn on their shared trunk.
 */
export const ELBOW_RUN = 19;
/** Ports cost more where they point away from the other end, so routes leave and enter facing it. */
export const AWAY_COST = 40;
/** Entering a bar through its top or bottom rather than at its start from the left. */
const TOP_ENTRY_COST = 20;
/**
 * Entering a diamond on its upper or lower edge beside the vertex, in line with a bar it passed:
 * as dear as a bend, so a route takes a vertex wherever one is in reach.
 */
const EDGE_ENTRY_COST = 24;
/** Edge entries keep this far in from a diamond's side vertices, where dependencies leave and arrive. */
const EDGE_ENTRY_INSET = 4;
/** A route may jog this far behind its predecessor's start and still count as going forward. */
export const FORWARD_SLACK = 16;

/**
 * Columns where a route passes straight beside a bar: as close as it may and, laid out `forward`,
 * well clear of its end.
 */
export function besideBar(box: Box, forward: boolean): number[] {
	const close = [box.left - BAR_SIDE_CLEARANCE, box.right + BAR_SIDE_CLEARANCE];
	return forward ? [box.left - SIDE_DISTANCE, ...close, box.right + SIDE_DISTANCE] : close;
}

export function center(box: Box): number {
	return (box.left + box.right) / 2;
}

/**
 * Where a dependency may leave its predecessor: the bottom or top near the
 * bar's end, its right end, or a milestone's vertices. `align` adds a port
 * straight above or below the successor's milestone, and `aside` ports near
 * the bar's end in line with the successor's entries, from which a route drops
 * straight into its top or bottom, or turns once into its side.
 */
export function sourcePorts(
	box: Box,
	milestone: boolean,
	below: boolean,
	align?: number,
	aside: readonly number[] = [],
): RoutePort[] {
	const middle = (box.top + box.bottom) / 2;
	const away = (direction: 1 | 3) => ((direction === 1) === below ? 0 : AWAY_COST);
	if (milestone) {
		const center = (box.left + box.right) / 2;
		const quarter = (box.right - box.left) / 4;
		// Vertices first, then the middles of the edges beside them.
		return [
			{ x: box.right, y: middle, direction: 0, cost: 2 },
			{ x: center, y: box.bottom, direction: 1, cost: away(1) },
			{ x: center, y: box.top, direction: 3, cost: away(3) },
			// The right half first: the left half is where dependencies arrive.
			...[-1, 1].map((side): RoutePort => ({
				x: box.right - quarter,
				y: middle + side * quarter,
				direction: 0,
				cost: 8,
			})),
			{ x: center + quarter, y: box.bottom - quarter, direction: 1, cost: 6 + away(1) },
			{ x: center + quarter, y: box.top + quarter, direction: 3, cost: 6 + away(3) },
			// The left half, where dependencies arrive, only when the rest is taken.
			{ x: center - quarter, y: box.bottom - quarter, direction: 1, cost: 16 + away(1) },
			{ x: center - quarter, y: box.top + quarter, direction: 3, cost: 16 + away(3) },
			// Points on the lower and upper edges in line with the successor or a bar beside the way.
			...aside
				.filter((x) => x > box.left + 2 && x < box.right - 2)
				.flatMap((x): RoutePort[] => {
					const rise = quarter * 2 - Math.abs(x - center);
					const cost = (x < center ? 16 : 6) + ELBOW_EXIT_COST;
					return [
						{ x, y: middle + rise, direction: 1, cost: cost + away(1) },
						{ x, y: middle - rise, direction: 3, cost: cost + away(3) },
					];
				}),
		];
	}
	// Exits sit apart near the bar's end, so routes leaving one bar never share a run; a short bar
	// packs them closer.
	const insets = EXIT_INSETS.filter((inset) => box.right - inset >= box.left + 3);
	const packed = Array.from({ length: 6 }, (_, index) => box.right - 6 - 2.5 * index).filter(
		(x) => x >= box.left + 2,
	);
	const xs =
		insets.length >= 3
			? insets.map((inset) => box.right - inset)
			: packed.length
				? packed
				: [(box.left + box.right) / 2];
	const aligned =
		align !== undefined && align > box.left + 1 && align < box.right - 1 ? [align] : [];
	const elbows = aside.filter(
		(x) =>
			x >= Math.max(box.left + 2, box.right - ELBOW_EXIT_REACH) &&
			x <= box.right - 2 &&
			xs.every((other) => Math.abs(other - x) >= 1),
	);
	return [
		...aligned.flatMap((x): RoutePort[] => [
			{ x, y: box.bottom, direction: 1, cost: away(1) },
			{ x, y: box.top, direction: 3, cost: away(3) },
		]),
		...xs.map((x, index): RoutePort => ({
			x,
			y: box.bottom,
			direction: 1,
			cost: away(1) + index * 3,
		})),
		...elbows.flatMap((x): RoutePort[] => [
			{ x, y: box.bottom, direction: 1, cost: away(1) + ELBOW_EXIT_COST },
			{ x, y: box.top, direction: 3, cost: away(3) + ELBOW_EXIT_COST },
		]),
		// Out of its right end, unless the bar is a sliver whose arrivals land right beside it.
		...(box.right - box.left >= RIGHT_EXIT_WIDTH
			? [{ x: box.right, y: middle, direction: 0, cost: 2 } satisfies RoutePort]
			: []),
		...xs.map((x, index): RoutePort => ({
			x,
			y: box.top,
			direction: 3,
			cost: away(3) + index * 3,
		})),
	];
}

/**
 * Where a dependency may enter its successor: the left end, or the top or
 * bottom near the bar's start, or a milestone's vertices. `align` adds ports
 * straight below or above where the predecessor's route turns, and on a diamond's
 * upper and lower edges beside its vertices, where a route passing a bar drops
 * onto it. A successor that awaits more dependencies (`crowded`) is entered from
 * the left above and below its middle, so another arrival fits beside, the upper
 * one first from above.
 */
export function targetPorts(
	box: Box,
	milestone: boolean,
	below: boolean,
	align: readonly number[] = [],
	crowded = false,
): RoutePort[] {
	const middle = (box.top + box.bottom) / 2;
	// Entering downward through the top suits a predecessor above.
	const away = (direction: 1 | 3) => ((direction === 1) === below ? 0 : AWAY_COST);
	/** Beside the middle: the side nearer the predecessor first. */
	const beside = (side: -1 | 1) => ((side === -1) === below ? 0 : 4);
	if (milestone) {
		const center = (box.left + box.right) / 2;
		const quarter = (box.right - box.left) / 4;
		// Along the upper and lower edges, clear of the side vertices; dearer past their middles.
		const rise = (x: number) =>
			((box.bottom - box.top) / 2) * (1 - Math.abs(x - center) / (2 * quarter));
		const edges = align.filter(
			(x) => Math.abs(x - center) >= 1 && Math.abs(x - center) <= 2 * quarter - EDGE_ENTRY_INSET,
		);
		const edgeCost = (x: number) => EDGE_ENTRY_COST + (Math.abs(x - center) > quarter ? 6 : 0);
		return [
			{ x: box.left, y: middle, direction: 0, cost: crowded ? 16 : 0 },
			{ x: center, y: box.top, direction: 1, cost: 2 + away(1) },
			{ x: center, y: box.bottom, direction: 3, cost: 2 + away(3) },
			// The left half only: the right half is where dependencies leave.
			...([-1, 1] as const).map((side): RoutePort => ({
				x: box.left + quarter,
				y: middle + side * quarter,
				direction: 0,
				cost: crowded ? beside(side) : 16,
			})),
			{ x: center - quarter, y: box.top + quarter, direction: 1, cost: 16 + away(1) },
			{ x: center - quarter, y: box.bottom - quarter, direction: 3, cost: 16 + away(3) },
			...edges.flatMap((x): RoutePort[] => [
				{ x, y: middle - rise(x), direction: 1, cost: edgeCost(x) + away(1) },
				{ x, y: middle + rise(x), direction: 3, cost: edgeCost(x) + away(3) },
			]),
		];
	}
	// Entries sit an arrowhead's width apart, so several can arrive at once.
	const insets = ENTRY_INSETS.filter((inset) => box.left + inset <= box.right - 3);
	const xs = insets.length ? insets.map((inset) => box.left + inset) : [(box.left + box.right) / 2];
	const aligned = align.filter((x) => x > box.left + 1 && x < box.right - 1);
	return [
		{ x: box.left, y: middle, direction: 0, cost: crowded ? SIDE_ENTRY_COST : 0 },
		// Further arrivals from the left land above and below the middle.
		...([-1, 1] as const).map((side): RoutePort => ({
			x: box.left,
			y: middle + side * SIDE_ENTRY_OFFSET,
			direction: 0,
			cost: crowded ? beside(side) : SIDE_ENTRY_COST,
		})),
		...aligned.flatMap((x): RoutePort[] => [
			{ x, y: box.top, direction: 1, cost: away(1) },
			{ x, y: box.bottom, direction: 3, cost: away(3) },
		]),
		// A successor is entered at its start from the left; the top and bottom near the start serve
		// further predecessors.
		...xs.map((x, index): RoutePort => ({
			x,
			y: box.top,
			direction: 1,
			cost: TOP_ENTRY_COST + away(1) + index * 3,
		})),
		...xs.map((x, index): RoutePort => ({
			x,
			y: box.bottom,
			direction: 3,
			cost: TOP_ENTRY_COST + away(3) + index * 3,
		})),
	];
}

/** Every few pixels along a successor's outline, for when its usual entries are all taken. */
export function outlinePorts(box: Box, milestone: boolean, below: boolean): RoutePort[] {
	const middle = (box.top + box.bottom) / 2;
	const center = (box.left + box.right) / 2;
	const away = (direction: 1 | 3) => ((direction === 1) === below ? 0 : AWAY_COST);
	const along = (from: number, to: number) =>
		Array.from(
			{ length: Math.max(0, Math.floor((to - from) / OUTLINE_STEP)) + 1 },
			(_, index) => from + index * OUTLINE_STEP,
		);
	if (milestone) {
		// Points on the diamond's edges: the left ones entered from the left, the upper and lower
		// ones from above and below.
		const halfWidth = (box.right - box.left) / 2;
		const halfHeight = (box.bottom - box.top) / 2;
		const edgeX = (y: number) => center - halfWidth * (1 - Math.abs(y - middle) / halfHeight);
		const edgeY = (x: number, side: -1 | 1) =>
			middle + side * halfHeight * (1 - Math.abs(x - center) / halfWidth);
		return [
			...along(box.top + 3, box.bottom - 3).map((y): RoutePort => ({
				x: edgeX(y),
				y,
				direction: 0,
				cost: 30,
			})),
			...along(box.left + 3, center).flatMap((x): RoutePort[] => [
				{ x, y: edgeY(x, -1), direction: 1, cost: 40 + away(1) },
				{ x, y: edgeY(x, 1), direction: 3, cost: 40 + away(3) },
			]),
		];
	}
	return [
		...along(box.top + 3, box.bottom - 3).map((y): RoutePort => ({
			x: box.left,
			y,
			direction: 0,
			cost: 30 + Math.abs(y - middle),
		})),
		...along(box.left + 3, box.right - 3).flatMap((x): RoutePort[] => [
			{ x, y: box.top, direction: 1, cost: 40 + away(1) + (x - box.left) / 4 },
			{ x, y: box.bottom, direction: 3, cost: 40 + away(3) + (x - box.left) / 4 },
		]),
	];
}

/** A route sharing another's last run into their successor pays this on top of the run it shares. */
const JOIN_COST = 48;
/**
 * Search steps a chart may spend, per dependency and at most, apart from its routing budget, on
 * routes that join another's last run or hooks run on to their successor's start; one such search
 * may take JOIN_SEARCH.
 */
export const JOIN_BUDGET_PER_ROUTE = 1_000;
export const JOIN_BUDGET = 24_000;
export const JOIN_SEARCH = 1_000;
/** A route joins another's last run from the side this far at least before its end, clear of its arrowhead. */
const JOIN_HEAD_GAP = ROUTE_VERTICAL_APPROACH + HEAD_CLEARANCE + ROUTE_SEPARATION;

/**
 * Where a route may join an earlier route's last run into the same successor and share its
 * entry: in line with that run at its start, or from either side where a vertical one crosses a
 * gutter, short of its arrowhead. Each costs JOIN_COST and the length left to share.
 */
export function joinPorts(run: RouteSegment, gutters: readonly number[]): RoutePort[] {
	const direction = routeDirection(run);
	const shared = (point: RoutePoint) => Math.abs(run.to.x - point.x) + Math.abs(run.to.y - point.y);
	const ports: RoutePort[] = [{ ...run.from, direction, cost: JOIN_COST + shared(run.from) }];
	if (direction % 2 === 0) return ports;
	for (const y of gutters) {
		const point = { x: run.from.x, y };
		if (
			(y - run.from.y) * (run.to.y - y) <= 0 ||
			Math.abs(y - run.from.y) < ROUTE_SEPARATION ||
			shared(point) < JOIN_HEAD_GAP
		)
			continue;
		const cost = JOIN_COST + shared(point);
		ports.push({ ...point, direction: 0, cost }, { ...point, direction: 2, cost });
	}
	return ports;
}

/** A route ending where it joins another's last run, carried on along that run into its entry. */
export function joined(points: RoutePoint[], joins: readonly RouteSegment[]): RoutePoint[] {
	const end = points.at(-1)!;
	const within = (value: number, from: number, to: number) =>
		value >= Math.min(from, to) - 0.01 && value <= Math.max(from, to) + 0.01;
	const run = joins.find(
		({ from, to }) =>
			Math.hypot(to.x - end.x, to.y - end.y) > 1 &&
			within(end.x, from.x, to.x) &&
			within(end.y, from.y, to.y),
	);
	if (!run) return points;
	// In line with the run, the route's last run carries on; from the side, it turns into it.
	return collinear(points.at(-2)!, end, run)
		? [...points.slice(0, -1), run.to]
		: [...points, run.to];
}

/** Two thin boxes through a diamond's middle, out to its vertices, so no run cuts a corner. */
export function diamondCross(box: Box): Box[] {
	const middle = (box.top + box.bottom) / 2;
	const center = (box.left + box.right) / 2;
	const eighthWidth = (box.right - box.left) / 8;
	const eighthHeight = (box.bottom - box.top) / 8;
	return [
		{ left: box.left, right: box.right, top: middle - eighthHeight, bottom: middle + eighthHeight },
		{ left: center - eighthWidth, right: center + eighthWidth, top: box.top, bottom: box.bottom },
	];
}

/** The four sides of a mark's bounds, as lines: runs keep off them lengthwise. */
export function boundsSides(box: Box): Box[] {
	return [
		{ ...box, bottom: box.top },
		{ ...box, top: box.bottom },
		{ ...box, right: box.left },
		{ ...box, left: box.right },
	];
}

/**
 * The square inside a milestone's diamond. Its corners are the middles of the
 * diamond's edges, so routes may run to those ports without entering the diamond.
 */
export function inscribed(box: Box): Box {
	const quarterWidth = (box.right - box.left) / 4;
	const quarterHeight = (box.bottom - box.top) / 4;
	return {
		left: box.left + quarterWidth,
		right: box.right - quarterWidth,
		top: box.top + quarterHeight,
		bottom: box.bottom - quarterHeight,
	};
}
