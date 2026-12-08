import { routeKinkCost, routeSegments } from "../../../orthogonal-routes/route-orthogonal";
import type { RoutePoint } from "../../../orthogonal-routes/route-types";
import { placeRoute } from "./place-route";
import { routeConflicts, runsCross } from "./route-conflicts";
import { addRoute, rebuildRoutes, type Routing } from "./routing-state";

/** Rerouting passes over routes that pass an arrowhead or lie along another route. */
const REPAIR_PASSES = 2;

/** How arrival orders compare once their conflicts tie: length, plus this per bend and per crossing. */
const REORDER_BEND_COST = 24;
const REORDER_CROSSING_COST = 60;
/** Arrivals into one successor are tried in the other order once they detour this far in all. */
const REORDER_DETOUR = 60;

export function kinOf(routing: Routing, index: number, at: number) {
	const { dependencies } = routing;
	return {
		leaving: dependencies[index]!.from === dependencies[at]!.from,
		arriving: dependencies[index]!.to === dependencies[at]!.to,
	};
}

/** How often a route passes another's arrowhead or lies along another route, either way round. */
function conflictsOf(routing: Routing, index: number): number {
	const own = routing.placed[index]!;
	let count = 0;
	routing.placed.forEach((other, at) => {
		if (at === index || !other) return;
		const kin = kinOf(routing, index, at);
		count += routeConflicts(own, other, kin) + routeConflicts(other, own, kin);
	});
	return count;
}

function routeLength(points: readonly RoutePoint[]): number {
	return routeSegments(points).reduce(
		(total, { from, to }) => total + Math.abs(to.x - from.x) + Math.abs(to.y - from.y),
		0,
	);
}

/** How often a route crosses the others. */
export function crossingsOf(routing: Routing, index: number): number {
	const runs = routeSegments(routing.placed[index]!);
	let count = 0;
	routing.placed.forEach((other, at) => {
		if (at === index || !other) return;
		for (const theirs of routeSegments(other))
			for (const run of runs) if (runsCross(run, theirs)) count += 1;
	});
	return count;
}

/** How routes read: their conflicts first, then their length, bends, kinks and crossings. */
interface Standing {
	readonly conflicts: number;
	readonly drawn: number;
}

function standing(routing: Routing, indices: readonly number[]): Standing {
	return {
		conflicts: indices.reduce((sum, index) => sum + conflictsOf(routing, index), 0),
		drawn: indices.reduce((sum, index) => {
			const points = routing.placed[index]!;
			return (
				sum +
				routeLength(points) +
				REORDER_BEND_COST * (points.length - 2) +
				routeKinkCost(points) +
				REORDER_CROSSING_COST * crossingsOf(routing, index)
			);
		}, 0),
	};
}

function better(a: Standing, b: Standing): boolean {
	return a.conflicts < b.conflicts || (a.conflicts === b.conflicts && a.drawn < b.drawn - 1e-6);
}

/** Whether arrivals detour, cross or conflict: only those are worth trying in another order. */
function strained(routing: Routing, indices: readonly number[]): boolean {
	return (
		indices.some((index) => conflictsOf(routing, index) > 0 || crossingsOf(routing, index) > 0) ||
		indices.reduce((sum, index) => {
			const points = routing.placed[index]!;
			const [start, end] = [points[0]!, points.at(-1)!];
			return sum + routeLength(points) - Math.abs(end.x - start.x) - Math.abs(end.y - start.y);
		}, 0) > REORDER_DETOUR
	);
}

/*
 * Arrivals into one successor take its entries in routing order, so the first can take the
 * entry that suits a later one. Try them in reverse and keep whichever order draws shorter,
 * straighter routes with fewer conflicts.
 */
export function reorderArrivals(routing: Routing): void {
	const { dependencies, placed, split } = routing;
	const arrivals = new Map<string, number[]>();
	dependencies.forEach((dependency, index) =>
		arrivals.set(dependency.to, [...(arrivals.get(dependency.to) ?? []), index]),
	);
	for (const [target, indices] of arrivals) {
		if (indices.length < 2 || !strained(routing, indices)) continue;
		// The other order; into a milestone, also the entries above and below its left vertex first.
		const plans = [
			{ order: indices.toReversed(), split: false },
			...(routing.chart.schedules.get(target)!.milestone ? [{ order: indices, split: true }] : []),
		];
		let kept = {
			routes: indices.map((index) => placed[index]),
			standing: standing(routing, indices),
			split: false,
		};
		for (const plan of plans) {
			// Without search budget left, another plan could only take the corridor.
			if (routing.budget.remaining <= 0) break;
			// The entries beside a milestone's vertex are worth trying only while arrivals still
			// cross or kink.
			if (plan.split) {
				indices.forEach((index, at) => (placed[index] = kept.routes[at]));
				const troubled = indices.some(
					(index) => crossingsOf(routing, index) > 0 || routeKinkCost(placed[index]!) > 0,
				);
				if (!troubled) break;
			}
			for (const index of indices) placed[index] = undefined;
			rebuildRoutes(routing);
			if (plan.split) split.add(target);
			for (const index of plan.order) {
				const points = placeRoute(routing, dependencies[index]!);
				placed[index] = points;
				addRoute(routing, dependencies[index]!, points);
			}
			split.delete(target);
			const tried = standing(routing, indices);
			if (better(tried, kept.standing))
				kept = {
					routes: indices.map((index) => placed[index]),
					standing: tried,
					split: plan.split,
				};
		}
		indices.forEach((index, at) => (placed[index] = kept.routes[at]));
		if (kept.split) split.add(target);
		rebuildRoutes(routing);
	}
}

/** A new route for one dependency around all the others, leaving the drawing as it was. */
function tryAgain(routing: Routing, index: number): RoutePoint[] | undefined {
	if (routing.reroutes >= REPAIR_PASSES * routing.dependencies.length) return undefined;
	routing.reroutes += 1;
	const kept = routing.placed[index];
	routing.placed[index] = undefined;
	rebuildRoutes(routing);
	const points = placeRoute(routing, routing.dependencies[index]!, routing.repairBudget);
	routing.placed[index] = kept;
	rebuildRoutes(routing);
	return points;
}

/**
 * Clear a conflict between a route and the one whose arrowhead it passes: reroute either,
 * and keep whichever change leaves the pair with the fewest conflicts, then the shortest.
 */
function resolve(routing: Routing, passer: number, owner: number): boolean {
	const { placed, versions } = routing;
	const pair = [passer, owner];
	let best = standing(routing, pair);
	let choice: { index: number; points: RoutePoint[] } | undefined;
	for (const index of pair) {
		const points = tryAgain(routing, index);
		if (!points) continue;
		const kept = placed[index];
		placed[index] = points;
		rebuildRoutes(routing);
		const after = standing(routing, pair);
		if (after.conflicts < best.conflicts && better(after, best)) {
			best = after;
			choice = { index, points };
		}
		placed[index] = kept;
		rebuildRoutes(routing);
	}
	if (!choice) return false;
	placed[choice.index] = choice.points;
	versions[choice.index] = versions[choice.index]! + 1;
	rebuildRoutes(routing);
	return true;
}

/*
 * Repair: a route placed early may lie where a later arrowhead had to land, or a
 * crowded fallback may pass one. Reroute each route that comes near another's
 * arrowhead or lies along another route, now that every other route is known, and
 * keep the new route only when it has fewer such conflicts.
 */
export function repairConflicts(routing: Routing): void {
	const { placed, versions } = routing;
	// Each conflicting pair is resolved once; again only once either route has changed.
	const tried = new Set<string>();
	for (let pass = 0; pass < REPAIR_PASSES; pass += 1) {
		let improved = false;
		placed.forEach((_, index) => {
			placed.forEach((other, at) => {
				const own = placed[index];
				if (
					at === index ||
					!own ||
					!other ||
					routeConflicts(own, other, kinOf(routing, index, at)) === 0
				)
					return;
				const pair = `${index}.${versions[index]}:${at}.${versions[at]}`;
				if (tried.has(pair)) return;
				tried.add(pair);
				if (resolve(routing, index, at)) improved = true;
			});
		});
		if (!improved) break;
	}
}
