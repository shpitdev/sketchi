import {
	DX,
	DY,
	KINK_COST,
	KINK_LENGTH,
	ROUTE_LEAD,
	ROUTE_SEPARATION,
	alongside,
	blocksSegment,
	prepareSearch,
	routeApproach,
	searchGrid,
	type Packing,
	type SearchWindow,
} from "./search-grid";
import type { RouteBox, RoutePoint, RouteRequest, RouteSegment } from "./route-types";

/** When the lanes are full, parallel runs keep at least this far apart; they never coincide. */
const ROUTE_DENSE_SEPARATION = 2.5;
const CROSSING_COST = 30;
/** A search weighing kinks may take this many times the steps its plain search took. */
const KINK_SEARCH_FACTOR = 2;
/** Search steps a chart may spend weighing kinks per dependency, and at most. */
export const ROUTE_KINK_BUDGET_PER_ROUTE = 1_500;
export const ROUTE_KINK_BUDGET = 48_000;
/** The first search looks this far around the ports, then four times as far. */
const WINDOW_MARGIN = 200;
const WINDOW_ROWS = 90;
/** A search gives up after this many steps, so one crowded plan cannot stall a build. */
const MAX_EXPANSIONS = 12_000;
/** Search steps one route may spend across its searches before it takes the caller's last resort. */
export const ROUTE_BUDGET = 12_000;
/** Search steps a chart may spend per dependency, and at most, before the rest take the last resort. */
export const ROUTE_CHART_BUDGET_PER_ROUTE = 6_000;
export const ROUTE_CHART_BUDGET = 160_000;

/**
 * A single straight run from a source port to a facing target port in line
 * with it, when one is clear: the cheapest such pair, or undefined.
 */
function straightRoute(request: RouteRequest): RoutePoint[] | undefined {
	let best: { cost: number; points: RoutePoint[] } | undefined;
	for (const source of request.sources)
		for (const target of request.targets) {
			if (source.direction !== target.direction) continue;
			const length =
				source.direction % 2 === 0
					? (target.x - source.x) * DX[source.direction]
					: (target.y - source.y) * DY[source.direction];
			const inLine =
				source.direction % 2 === 0
					? Math.abs(source.y - target.y) < 0.01
					: Math.abs(source.x - target.x) < 0.01;
			if (!inLine || length < (source.lead ?? ROUTE_LEAD) + routeApproach(target.direction))
				continue;
			const blocked =
				request.obstacles.some(
					(obstacle) => !obstacle.own && blocksSegment(obstacle, source, target),
				) ||
				request.routed.some(
					(segment) =>
						!request.trunks?.has(segment) &&
						!request.joins?.has(segment) &&
						alongside(source, target, segment),
				);
			const cost = source.cost + target.cost + length;
			if (!blocked && (!best || cost < best.cost)) best = { cost, points: [source, target] };
		}
	return best?.points;
}

/**
 * The cheapest orthogonal route from any source port to any target port, or
 * undefined when none is found within the search budget. It searches near the
 * ports, then wider, then packs routes closer.
 */
export function routeOrthogonal(request: RouteRequest): RoutePoint[] | undefined {
	const straight = straightRoute(request);
	if (straight) return straight;
	const points = [...request.sources, ...request.targets];
	const around = (horizontal: number, vertical: number): SearchWindow => ({
		left: Math.min(...points.map((point) => point.x)) - horizontal,
		right: Math.max(...points.map((point) => point.x)) + horizontal,
		top: Math.min(...points.map((point) => point.y)) - vertical,
		bottom: Math.max(...points.map((point) => point.y)) + vertical,
	});
	const strict = {
		separation: ROUTE_SEPARATION,
		lanes: request.lanes,
		splits: [0.5],
		crossingCost: request.crossingCost ?? CROSSING_COST,
	} satisfies Packing;
	const { behind } = request;
	const back: Packing = behind === undefined ? strict : { ...strict, behind };
	// When the lanes are full, routes pack closer; they still never lie on one another.
	const dense: Packing = {
		...back,
		separation: ROUTE_DENSE_SEPARATION,
		lanes: request.denseLanes,
		splits: [0.25, 0.5, 0.75],
		crossingCost: 2,
	};
	const near = around(WINDOW_MARGIN, WINDOW_ROWS);
	const ported = around(4 * WINDOW_MARGIN, 4 * WINDOW_ROWS);
	const { reach } = request;
	const wide: SearchWindow = reach
		? {
				left: Math.min(ported.left, reach.left),
				right: Math.max(ported.right, reach.right),
				top: Math.min(ported.top, request.top),
				bottom: Math.max(ported.bottom, request.bottom),
			}
		: ported;
	// Once a chart has spent its routing budget, the rest take the caller's last resort.
	const budget = request.budget;
	const kinkBudget = request.kinkBudget;
	/*
	 * Weighing kinks takes a dearer search, so a route is found without them first. Only one that
	 * kinks searches the same grid again under kink costs, for a route cheaper than that one with
	 * its kinks paid, within a few times the steps the first search took and on a budget of its
	 * own: the cheapest route under kink costs, for a fraction of the search, and never at the
	 * cost of routing the rest.
	 */
	const attempt = (window: SearchWindow, packing: Packing, weighKinks: boolean) => {
		if (budget && budget.remaining <= 0) return undefined;
		const grid = prepareSearch(request, window, packing);
		const plain = searchGrid(
			grid,
			false,
			Infinity,
			Math.min(MAX_EXPANSIONS, request.limit ?? MAX_EXPANSIONS),
		);
		if (budget) budget.remaining -= plain.expansions;
		if (!plain.points) return undefined;
		const kinks = routeKinkCost(plain.points);
		if (!weighKinks || !kinkBudget || kinkBudget.remaining <= 0 || kinks === 0) return plain.points;
		const kinked = searchGrid(
			grid,
			true,
			plain.cost! + kinks - 1e-6,
			Math.min(MAX_EXPANSIONS, KINK_SEARCH_FACTOR * plain.expansions, kinkBudget.remaining),
		);
		kinkBudget.remaining -= kinked.expansions;
		return kinked.points ?? plain.points;
	};
	return (
		(request.wide ? undefined : attempt(near, back, true)) ??
		attempt(wide, back, true) ??
		attempt(wide, dense, false)
	);
}

/** What a route's kinks cost: a turn after any run but its first that is shorter than KINK_LENGTH. */
export function routeKinkCost(points: readonly RoutePoint[]): number {
	const runs = routeSegments(points);
	let cost = 0;
	for (const { from, to } of runs.slice(1, -1))
		if (Math.abs(to.x - from.x) + Math.abs(to.y - from.y) < KINK_LENGTH) cost += KINK_COST;
	return cost;
}

/** A route's runs, for later routes to keep clear of. */
export function routeSegments(points: readonly RoutePoint[]): RouteSegment[] {
	return points.slice(1).map((to, index) => ({ from: points[index]!, to }));
}

/**
 * The box around a route's arrowhead: its last run's final `length` pixels,
 * widened by `margin` on every side. Other routes keep out of it.
 */
export function routeHead(points: readonly RoutePoint[], length: number, margin: number): RouteBox {
	const end = points.at(-1)!;
	const before = points.at(-2)!;
	const run = Math.abs(end.x - before.x) + Math.abs(end.y - before.y);
	const ratio = Math.min(1, length / Math.max(run, 0.01));
	const start = { x: end.x + (before.x - end.x) * ratio, y: end.y + (before.y - end.y) * ratio };
	return {
		left: Math.min(start.x, end.x) - margin,
		right: Math.max(start.x, end.x) + margin,
		top: Math.min(start.y, end.y) - margin,
		bottom: Math.max(start.y, end.y) + margin,
	};
}
