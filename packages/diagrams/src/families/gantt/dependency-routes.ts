/**
 * Where Gantt dependencies leave and enter their tasks, how routes conflict and are repaired,
 * and the corridor route for when the search finds none.
 */
import {
	collinear,
	ROUTE_APPROACH,
	ROUTE_SEPARATION,
	ROUTE_VERTICAL_APPROACH,
	type RouteDirection,
	routeHead,
	type RouteObstacle,
	type RoutePoint,
	type RoutePort,
	type RouteSegment,
	routeSegments,
} from "./routing";
import type { Box, Row } from "./render";

/** A corridor between the date column and the axis start, free for dependencies. */
export const CORRIDOR_WIDTH = 24;
/** Routes keep this far above and below bars, and farther beside them. */
export const BAR_CLEARANCE = 4;
export const BAR_SIDE_CLEARANCE = 8;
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
/** Other routes keep this far from an arrowhead, and a new arrowhead this far from other routes. */
export const HEAD_CLEARANCE = 6;
/**
 * No other route crosses this much of an arrow's last run: a line across it, even behind the
 * arrowhead, reads as ending there.
 */
export const HEAD_KEEP_OUT = 40;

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

/** Rerouting passes over routes that pass an arrowhead or lie along another route. */
export const REPAIR_PASSES = 2;
/** Search steps the repair passes may spend, on top of the chart's budget. */
export const REPAIR_BUDGET = 48_000;
/** How arrival orders compare once their conflicts tie: length, plus this per bend and per crossing. */
export const REORDER_BEND_COST = 24;
export const REORDER_CROSSING_COST = 60;
/** Arrivals into one successor are tried in the other order once they detour this far in all. */
export const REORDER_DETOUR = 60;
/**
 * What reads as an arrowhead: a side entry's last stretch as far as other routes keep out of
 * it, the final pixels of a top or bottom entry, and a margin around them.
 */
const CONFLICT_HEAD = 12;
const CONFLICT_MARGIN = 4.5;
/** Parallel runs of two routes closer than this read as one line. */
const CONFLICT_GAP = 2;

/**
 * Where another route would read as running through this route's arrowhead: across a side
 * entry's kept-out last stretch, or, `strictly`, through the arrowhead itself.
 */
export function conflictHead(points: readonly RoutePoint[], strictly = false): Box {
	const side = !strictly && Math.abs(points.at(-1)!.y - points.at(-2)!.y) < 0.01;
	return routeHead(points, side ? HEAD_KEEP_OUT : CONFLICT_HEAD, CONFLICT_MARGIN);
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

/** Whether a route doubles back: a run heading against an earlier run along the same axis. */
export function doublesBack(points: readonly RoutePoint[]): boolean {
	const headings = new Set<RouteDirection>();
	for (const run of routeSegments(points)) {
		const direction = routeDirection(run);
		if (headings.has(((direction + 2) % 4) as RouteDirection)) return true;
		headings.add(direction);
	}
	return false;
}

/** Whether two routes end at one point, where one joined the other's last run. */
function sharedEnd(a: readonly RoutePoint[], b: readonly RoutePoint[]): boolean {
	const [end, other] = [a.at(-1)!, b.at(-1)!];
	return Math.hypot(end.x - other.x, end.y - other.y) < 0.01;
}

/**
 * How often route `a` passes route `b`'s arrowhead or lies along one of its runs. Routes out of
 * one predecessor may share their first runs, and routes into one successor their last, as far
 * as one arrowhead when one joined the other's.
 */
export function routeConflicts(
	a: readonly RoutePoint[],
	b: readonly RoutePoint[],
	kin: { readonly leaving: boolean; readonly arriving: boolean },
	strictly = false,
): number {
	const head = conflictHead(b, strictly);
	const runs = routeSegments(a);
	const others = routeSegments(b);
	// Routes out of one predecessor may share a trunk: carrying on along it, a route passes behind
	// a sibling's arrowhead, not through it.
	const trunk = kin.leaving && collinear(runs[0]!.from, runs[0]!.to, others[0]);
	const arrowhead = trunk ? conflictHead(b, true) : head;
	const joint = kin.arriving && sharedEnd(a, b);
	let count = 0;
	runs.forEach((run, index) => {
		const last = index === runs.length - 1;
		if (!(joint && last) && segmentEnters(run, index === 0 ? arrowhead : head)) count += 1;
		others.forEach((other, at) => {
			const shared =
				(kin.leaving && index === 0 && at === 0) ||
				(kin.arriving && index === runs.length - 1 && at === others.length - 1);
			if (!shared && runsBeside(run.from, run.to, other, CONFLICT_GAP) && overlapOf(run, other) > 1)
				count += 1;
		});
	});
	return count;
}

/** How far two parallel runs overlap along their length. */
function overlapOf(a: RouteSegment, b: RouteSegment): number {
	const horizontal = Math.abs(a.from.y - a.to.y) < 0.01;
	const span = (run: RouteSegment) =>
		horizontal
			? [Math.min(run.from.x, run.to.x), Math.max(run.from.x, run.to.x)]
			: [Math.min(run.from.y, run.to.y), Math.max(run.from.y, run.to.y)];
	const [aLow, aHigh] = span(a);
	const [bLow, bHigh] = span(b);
	return Math.min(aHigh!, bHigh!) - Math.max(aLow!, bLow!);
}

/** Which way a run heads. */
export function routeDirection({ from, to }: RouteSegment): RouteDirection {
	if (Math.abs(from.y - to.y) < 0.01) return to.x > from.x ? 0 : 2;
	return to.y > from.y ? 1 : 3;
}

/** Whether two runs cross: one passes through the other's interior, not at either's end. */
export function runsCross(a: RouteSegment, b: RouteSegment): boolean {
	const horizontal = (run: RouteSegment) => Math.abs(run.from.y - run.to.y) < 0.01;
	if (horizontal(a) === horizontal(b)) return false;
	const [level, upright] = horizontal(a) ? [a, b] : [b, a];
	const x = upright.from.x;
	const y = level.from.y;
	return (
		x > Math.min(level.from.x, level.to.x) + 0.01 &&
		x < Math.max(level.from.x, level.to.x) - 0.01 &&
		y > Math.min(upright.from.y, upright.to.y) + 0.01 &&
		y < Math.max(upright.from.y, upright.to.y) - 0.01
	);
}

/** Whether a route's run enters a box's interior. */
export function segmentEnters(segment: RouteSegment, box: Box): boolean {
	const { from, to } = segment;
	return (
		Math.max(from.x, to.x) > box.left &&
		Math.min(from.x, to.x) < box.right &&
		Math.max(from.y, to.y) > box.top &&
		Math.min(from.y, to.y) < box.bottom
	);
}

/**
 * The square inside a milestone's diamond. Its corners are the middles of the
 * diamond's edges, so routes may run to those ports without entering the diamond.
 */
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

/** Corridor routes try offsets this far apart, nearest the preferred one first. */
const CORRIDOR_STEP = 1;
/** The corridor's first column, clear of the date column's edge. */
const CORRIDOR_LEFT = 1.5;
/** Gaps a corridor route keeps from earlier routes, widest first; it settles for the widest it can keep. */
const CORRIDOR_GAPS = [2.5, 2, 0.3, 0.05, 0];
/** Exits along a short predecessor are tried this close together. */
const CORRIDOR_FINE_STEP = 0.5;
/** Exits are tried this far either side of a bar's preferred exit. */
const CORRIDOR_EXIT_REACH = 12;

/** Offsets around `center` within `reach`, `step` apart, nearest first. */
function nearest(center: number, reach: number, step = CORRIDOR_STEP): number[] {
	const steps = Math.max(0, Math.floor(reach / step));
	return [
		center,
		...Array.from({ length: steps }, (_, index) => (index + 1) * step).flatMap((offset) => [
			center + offset,
			center - offset,
		]),
	];
}

/** Whether a run lies along an earlier one closer than `gap`. */
export function runsBeside(
	from: RoutePoint,
	to: RoutePoint,
	segment: RouteSegment,
	gap: number,
): boolean {
	const horizontal = Math.abs(from.y - to.y) < 0.01;
	if (horizontal !== Math.abs(segment.from.y - segment.to.y) < 0.01) return false;
	const offset = horizontal ? Math.abs(from.y - segment.from.y) : Math.abs(from.x - segment.from.x);
	if (offset >= gap) return false;
	const [low, high] = horizontal
		? [Math.min(from.x, to.x), Math.max(from.x, to.x)]
		: [Math.min(from.y, to.y), Math.max(from.y, to.y)];
	const [otherLow, otherHigh] = horizontal
		? [Math.min(segment.from.x, segment.to.x), Math.max(segment.from.x, segment.to.x)]
		: [Math.min(segment.from.y, segment.to.y), Math.max(segment.from.y, segment.to.y)];
	return Math.min(high, otherHigh) - Math.max(low, otherLow) > 0;
}

/**
 * The last resort when the search finds no route within its budget: down from the
 * predecessor's end into the gutter below its row, left to the corridor before the
 * axis, along it to the successor's row, and right into the successor's start.
 * Gutters, the corridor and a row's stretch before its task hold no bars or text; the
 * route keeps as clear of the bars and diamonds beside them as a searched route does.
 * Each run takes the nearest offset that keeps clear of earlier routes and
 * arrowheads, or failing that the nearest that at least never lies on a route.
 */
export function corridorRoute(ends: {
	/** Marks its gutter run keeps above or below: every mark but its own, laid out clear. */
	readonly marks: readonly Box[];
	readonly source: Box;
	readonly sourceMilestone: boolean;
	readonly sourceRow: Row;
	readonly target: Box;
	readonly targetMilestone: boolean;
	readonly rowsTop: number;
	readonly rowsBottom: number;
	readonly routed: readonly RouteSegment[];
	readonly heads: readonly RouteObstacle[];
	readonly taken: readonly RoutePoint[];
	/** First runs of the routes leaving this one's predecessor, which its own first run may lie beside. */
	readonly siblings: ReadonlySet<RouteSegment>;
}): RoutePoint[] {
	const { source, target, routed } = ends;
	const heads = ends.heads.map(({ box }) => box);
	/** A run, and whether it is the route's first, which may lie beside its siblings'. */
	type Run = readonly [RoutePoint, RoutePoint, boolean?];
	const level = routed.filter((segment) => Math.abs(segment.from.y - segment.to.y) < 0.01);
	const upright = routed.filter((segment) => Math.abs(segment.from.y - segment.to.y) >= 0.01);
	/**
	 * How closely a run comes to earlier routes: 0 keeps every gap and arrowhead clear; through an
	 * arrowhead is as bad as nearly touching a route; 4 lies on one.
	 */
	const tierOf = ([from, to, leaving]: Run) => {
		const horizontal = Math.abs(from.y - to.y) < 0.01;
		const at = horizontal ? from.y : from.x;
		const low = horizontal ? Math.min(from.x, to.x) : Math.min(from.y, to.y);
		const high = horizontal ? Math.max(from.x, to.x) : Math.max(from.y, to.y);
		let gap = Infinity;
		for (const segment of horizontal ? level : upright) {
			// A route may leave beside the others leaving its predecessor, on its first run only.
			if (leaving && ends.siblings.has(segment)) continue;
			const offset = Math.abs((horizontal ? segment.from.y : segment.from.x) - at);
			if (offset >= gap) continue;
			const otherLow = horizontal
				? Math.min(segment.from.x, segment.to.x)
				: Math.min(segment.from.y, segment.to.y);
			const otherHigh = horizontal
				? Math.max(segment.from.x, segment.to.x)
				: Math.max(segment.from.y, segment.to.y);
			if (Math.min(high, otherHigh) - Math.max(low, otherLow) > 0) gap = offset;
		}
		const tier = CORRIDOR_GAPS.findIndex((distance) => gap >= distance);
		return heads.some((box) => segmentEnters({ from, to }, box)) ? Math.max(tier, 3) : tier;
	};
	/** The candidate whose closest run keeps the widest gap, then whose runs keep wider gaps overall. */
	const choose = <T>(
		candidates: readonly T[],
		runs: (candidate: T) => Run[],
		extra: (candidate: T) => boolean = () => true,
	): T => {
		let best: { candidate: T; score: number } | undefined;
		for (const candidate of candidates) {
			const tiers = runs(candidate).map((run) => tierOf(run));
			const score =
				Math.max(...tiers, extra(candidate) ? 0 : 1) * 100 +
				tiers.reduce((sum, tier) => sum + tier, 0);
			if (!best || score < best.score) best = { candidate, score };
			if (score === 0) break;
		}
		return best!.candidate;
	};
	const sourceCenter = (source.left + source.right) / 2;
	const halfWidth = (source.right - source.left) / 2;
	// A bar is left near its end, through its bottom or else its top; a milestone through the
	// vertices there or the edges beside them.
	const along = (side: 1 | -1) =>
		ends.sourceMilestone
			? nearest(sourceCenter, halfWidth - 4, CORRIDOR_FINE_STEP).map((x) => ({
					x,
					y: (side === 1 ? source.bottom : source.top) - side * Math.abs(x - sourceCenter),
				}))
			: nearest(
					Math.max(sourceCenter, source.right - 6),
					Math.min(2 * halfWidth, CORRIDOR_EXIT_REACH),
					CORRIDOR_FINE_STEP,
				)
					.filter((x) => x >= source.left + 0.5 && x <= source.right - 0.5)
					.map((x) => ({ x, y: side === 1 ? source.bottom : source.top }));
	// Whole-pixel gutter heights first; half and tenth pixels only when a crowded gutter leaves
	// nothing else.
	const heights = (at: number) => [
		...nearest(at, 8),
		...nearest(at, 8, CORRIDOR_FINE_STEP),
		...nearest(at + 0.1, 8, 0.1),
	];
	const corridorMiddle = CORRIDOR_WIDTH / 2;
	// A gutter run from the exit to the corridor keeps above or below every mark it passes.
	const clearOfMarks = (y: number, exitX: number) =>
		ends.marks.every(
			(box) =>
				box.right <= CORRIDOR_LEFT ||
				box.left >= exitX ||
				y <= box.top - BAR_CLEARANCE ||
				y >= box.bottom + BAR_CLEARANCE,
		);
	const below = heights(ends.sourceRow.top + ends.sourceRow.height).filter(
		(y) => y >= source.bottom + 2 && y <= ends.rowsBottom - 1,
	);
	const above = heights(ends.sourceRow.top).filter(
		(y) => y <= source.top - 2 && y >= ends.rowsTop + 1,
	);
	// The exit first, judged along its gutter's middle to the corridor; then the gutter height
	// that suits it.
	const exitsBy = (clear: boolean) =>
		[
			...along(1).map(
				(point) => [point, below.filter((y) => !clear || clearOfMarks(y, point.x))] as const,
			),
			...along(-1).map(
				(point) => [point, above.filter((y) => !clear || clearOfMarks(y, point.x))] as const,
			),
		].filter(([, gutters]) => gutters.length > 0);
	// Gutter heights clear of the marks beside them where any exit has one; else any height.
	const clearExits = exitsBy(true);
	const exits = clearExits.length > 0 ? clearExits : exitsBy(false);
	const [exit, gutters] = choose(exits, ([point, gutters]) => [
		[point, { x: point.x, y: gutters[0]! }, true],
		[
			{ x: point.x, y: gutters[0]! },
			{ x: corridorMiddle, y: gutters[0]! },
		],
	]);
	const gutter = choose(gutters, (y) => [
		[exit, { x: exit.x, y }, true],
		[
			{ x: exit.x, y },
			{ x: corridorMiddle, y },
		],
	]);
	const middle = (target.top + target.bottom) / 2;
	const half = (target.bottom - target.top) / 2;
	const aspect = (target.right - target.left) / (target.bottom - target.top);
	// A bar is entered through its left side; a milestone through its left vertex or the edges beside it.
	const entries = nearest(middle, half - (ends.targetMilestone ? 4 : 3)).map((y) => ({
		x: ends.targetMilestone ? target.left + Math.abs(y - middle) * aspect : target.left,
		y,
	}));
	// The entry first, judged from the corridor's middle; then the column that suits both ends.
	const entry = choose(
		entries,
		(point) => [[{ x: corridorMiddle, y: point.y }, point]],
		(point) => {
			const head = routeHead(
				[{ x: point.x - ROUTE_APPROACH, y: point.y }, point],
				ROUTE_APPROACH,
				CONFLICT_MARGIN,
			);
			return (
				ends.taken.every((other) => Math.hypot(other.x - point.x, other.y - point.y) >= 3) &&
				!routed.some((segment) => segmentEnters(segment, head))
			);
		},
	);
	// Half-pixel columns first; tenths only when a crowded corridor leaves nothing else.
	const reach = corridorMiddle - CORRIDOR_LEFT;
	const corridor = choose(
		[
			...nearest(corridorMiddle, reach, CORRIDOR_FINE_STEP),
			...nearest(corridorMiddle + 0.1, reach - 0.1, 0.1),
		],
		(x) => [
			[
				{ x: exit.x, y: gutter },
				{ x, y: gutter },
			],
			[
				{ x, y: gutter },
				{ x, y: entry.y },
			],
			[{ x, y: entry.y }, entry],
		],
	);
	return [
		exit,
		{ x: exit.x, y: gutter },
		{ x: corridor, y: gutter },
		{ x: corridor, y: entry.y },
		entry,
	];
}
