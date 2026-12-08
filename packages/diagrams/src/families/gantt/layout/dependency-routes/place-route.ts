import {
	ROUTE_APPROACH,
	ROUTE_LEAD,
	ROUTE_SEPARATION,
} from "../../../orthogonal-routes/search-grid";
import { ROUTE_BUDGET, routeOrthogonal } from "../../../orthogonal-routes/route-orthogonal";
import type {
	RouteObstacle,
	RoutePoint,
	RoutePort,
	RouteRequest,
	RouteSegment,
} from "../../../orthogonal-routes/route-types";
import { BAR_CLEARANCE, BAR_SIDE_CLEARANCE, corridorRoute } from "./corridor-route";
import { entryPorts, openEntries, reservedEntries } from "./open-entries";
import { doublesBack, routeDirection, runsBeside } from "./route-conflicts";
import { addRoute, between, type Dependency, type Placement, type Routing } from "./routing-state";
import {
	AWAY_COST,
	ELBOW_RUN,
	ENTRY_INSETS,
	EXIT_INSETS,
	FORWARD_SLACK,
	JOIN_SEARCH,
	RIGHT_EXIT_WIDTH,
	SHORT_LEAD,
	besideBar,
	boundsSides,
	center,
	diamondCross,
	inscribed,
	joinPorts,
	joined,
	sourcePorts,
} from "./task-ports";

/** A route keeps this far off its own predecessor and successor, but for its runs out of and into them. */
const OWN_CLEARANCE = 3;

/** Bars, labels and the plot's edge: what a route avoids that never moves as routes land. */
function fixedObstacles({ routing, dependency }: Placement): RouteObstacle[] {
	return [
		...[...routing.markBoxes].flatMap(([id, box]): RouteObstacle[] =>
			id !== dependency.from && id !== dependency.to
				? [{ box, clearance: BAR_CLEARANCE, sideClearance: BAR_SIDE_CLEARANCE }]
				: routing.chart.schedules.get(id)!.milestone
					? // A diamond: its inner square, a thin cross out to its vertices, and its bounds'
						// sides, which runs may cross but not follow.
						[
							{ box: inscribed(box), clearance: OWN_CLEARANCE, own: true },
							...diamondCross(box).map((arm) => ({ box: arm, clearance: 0.5, own: true })),
							...boundsSides(box).map((side) => ({
								box: side,
								clearance: OWN_CLEARANCE,
								own: true,
								parallel: true,
							})),
						]
					: [{ box, clearance: OWN_CLEARANCE, own: true }],
		),
		...routing.obstacles,
	];
}

/** Where a route may leave its predecessor. */
function routeSources(
	placement: Placement,
	trunkPorts: ReadonlyMap<string, RoutePort>,
): RoutePort[] {
	const { routing, dependency, source, target, sourceMilestone, targetMilestone, below } =
		placement;
	return [
		// Where earlier routes leave the predecessor, so this one may share their trunk.
		...trunkPorts.values(),
		// Out of a bar's right end with a shorter lead, to turn straight into a successor's top or
		// bottom entry just past it: a tiny successor starting at the bar's end takes one elbow.
		...(sourceMilestone || source.right - source.left < RIGHT_EXIT_WIDTH
			? []
			: (targetMilestone
					? [center(target)]
					: ENTRY_INSETS.some((inset) => target.left + inset <= target.right - 3)
						? ENTRY_INSETS.filter((inset) => target.left + inset <= target.right - 3).map(
								(inset) => target.left + inset,
							)
						: [center(target)]
				)
					.filter((x) => x - source.right >= SHORT_LEAD && x - source.right < ROUTE_LEAD)
					.map((x): RoutePort => ({
						x: source.right,
						y: (source.top + source.bottom) / 2,
						direction: 0,
						cost: 2,
						lead: x - source.right,
					}))),
		...sourcePorts(
			source,
			sourceMilestone,
			below,
			targetMilestone ? center(target) : undefined,
			// Exits from which a route drops straight into the successor's top or bottom entries,
			// turns once into its side entries, or passes straight down beside another bar.
			[
				...(targetMilestone
					? [target.left - ELBOW_RUN, target.left + (target.right - target.left) / 4 - ELBOW_RUN]
					: [
							target.left - ELBOW_RUN,
							...ENTRY_INSETS.filter((inset) => target.left + inset <= target.right - 3).map(
								(inset) => target.left + inset,
							),
						]),
				...[...routing.markBoxes].flatMap(([id, box]) =>
					id === dependency.from || id === dependency.to
						? []
						: besideBar(box, routing.chart.forward),
				),
			],
		),
	];
}

/** Search a route; boxed in, it may pass closer behind other arrowheads and through reserved entries. */
function searchRoute(
	{ routing, dependency }: Placement,
	fixed: readonly RouteObstacle[],
	request: RouteRequest,
): RoutePoint[] | undefined {
	return (
		routeOrthogonal(request) ??
		routeOrthogonal({
			...request,
			obstacles: [
				...fixed,
				...routing.heads.map((head) =>
					head.from === dependency.from ? head.arrowhead : head.keepOut,
				),
			],
			pastTrunk: new Map(
				routing.heads.flatMap((head) =>
					head.from === dependency.from ? [[head.keepOut, head.trunk] as const] : [],
				),
			),
		})
	);
}

/** Whether a run down or up column `x` to `to` passes clear of every mark between. */
function clearDown(
	{ routing, dependency, source, below }: Placement,
	x: number,
	to: number,
): boolean {
	return [...routing.markBoxes].every(
		([id, box]) =>
			id === dependency.from ||
			id === dependency.to ||
			x <= box.left - BAR_SIDE_CLEARANCE ||
			x >= box.right + BAR_SIDE_CLEARANCE ||
			(below
				? box.top - BAR_CLEARANCE >= to || box.bottom <= source.bottom
				: box.bottom + BAR_CLEARANCE <= to || box.top >= source.top),
	);
}

/**
 * Whether a route can reach a join without doubling back: down or up a column it can leave its
 * predecessor by, or one beside a mark, clear of every mark between, then on into the join.
 */
function reachable(
	placement: Placement,
	columns: readonly number[],
	{ x, y, direction }: RoutePort,
): boolean {
	const { leaves, source } = placement;
	return direction % 2 === 1
		? x >= leaves - 0.5 && clearDown(placement, x, y)
		: columns.some(
				(column) =>
					column >= leaves - 0.5 &&
					column <= source.right + ROUTE_LEAD + 0.5 &&
					(direction === 0 ? column <= x - ROUTE_APPROACH : column >= x + ROUTE_APPROACH) &&
					clearDown(placement, column, y),
			);
}

/** Whether a join's share of the run lies along no other route: none but those ending where the run does. */
function alongNone(routing: Routing, port: RoutePort, run: RouteSegment): boolean {
	return !routing.routed.some(
		(segment) =>
			segment !== run &&
			!(
				routing.lastRuns.has(segment) &&
				Math.hypot(segment.to.x - run.to.x, segment.to.y - run.to.y) < 0.01
			) &&
			runsBeside(port, run.to, segment, ROUTE_SEPARATION),
	);
}

/**
 * A route that doubles back into its own entry may instead join the last run of an earlier
 * arrival and share its entry, when that costs less and runs forward. A join is worth a search
 * only where a route can reach it without doubling back.
 */
function joinedRoute(
	placement: Placement,
	fixed: readonly RouteObstacle[],
	request: RouteRequest,
	open: readonly RoutePort[],
	joins: readonly RouteSegment[],
	alone: RoutePoint[] | undefined,
): RoutePoint[] | undefined {
	const { routing, source, sourceMilestone, below } = placement;
	const { joinBudget } = routing;
	const columns = [
		...sourcePorts(source, sourceMilestone, below).map((port) => port.x),
		source.right + ROUTE_LEAD,
		...[...routing.markBoxes].flatMap(([, box]) => besideBar(box, routing.chart.forward)),
	];
	const joinTargets =
		routing.chart.forward && alone && doublesBack(alone)
			? joins.flatMap((run) =>
					joinPorts(run, routing.gutters).filter(
						(port) => reachable(placement, columns, port) && alongNone(routing, port, run),
					),
				)
			: [];
	if (joinTargets.length === 0 || joinBudget.remaining <= 0) return undefined;
	const allowed = Math.min(JOIN_SEARCH, joinBudget.remaining);
	const steps = { remaining: allowed };
	const shared = searchRoute(placement, fixed, {
		...request,
		targets: [...open, ...joinTargets],
		joins: new Set(joins),
		budget: steps,
		limit: allowed,
		// Plain searches only: weighing kinks draws on the chart's own budget.
		kinkBudget: { remaining: 0 },
	});
	joinBudget.remaining -= allowed - steps.remaining;
	return shared;
}

/**
 * A hook back into a later top or bottom entry runs on along its gutter to an entry nearer the
 * successor's start where it can, so its last turn keeps clear of its arrowhead: the last
 * arrival only, as an earlier one would take the entry a later one drops straight into.
 */
function onToStart(
	{ routing, dependency }: Placement,
	request: RouteRequest,
	open: readonly RoutePort[],
	points: RoutePoint[],
): RoutePoint[] {
	const { joinBudget } = routing;
	if (points.length < 4 || routing.pending.get(dependency.to)! > 1 || !doublesBack(points))
		return points;
	const [corner, turn, end] = points.slice(-3) as [RoutePoint, RoutePoint, RoutePoint];
	if (
		Math.abs(turn.x - end.x) >= 0.01 ||
		Math.abs(corner.y - turn.y) >= 0.01 ||
		turn.x >= corner.x - 0.01
	)
		return points;
	const direction = end.y > turn.y ? 1 : 3;
	const earlier = open
		.filter(
			(port) =>
				port.direction === direction && Math.abs(port.y - end.y) < 0.01 && port.x < end.x - 1,
		)
		.toSorted((a, b) => a.x - b.x);
	for (const port of earlier) {
		if (joinBudget.remaining <= 0) break;
		const allowed = Math.min(JOIN_SEARCH, joinBudget.remaining);
		const steps = { remaining: allowed };
		const extended = routeOrthogonal({
			...request,
			sources: [{ ...corner, direction: 2, cost: 0 }],
			targets: [port],
			budget: steps,
			limit: allowed,
			kinkBudget: { remaining: 0 },
		});
		joinBudget.remaining -= allowed - steps.remaining;
		if (extended?.length === 3 && Math.abs(extended[1]!.y - corner.y) < 0.01)
			return [...points.slice(0, -2), extended[1]!, port];
	}
	return points;
}

/** The best route for one dependency around everything placed so far. */
export function placeRoute(
	routing: Routing,
	dependency: Dependency,
	pool = routing.budget,
): RoutePoint[] {
	const { chart, keepOuts, leaving, arriving } = routing;
	routing.placements += 1;
	const granted = Math.min(ROUTE_BUDGET, pool.remaining);
	const own = { remaining: granted };
	const placement = startPlacement(routing, dependency);
	const { source, target, below } = placement;
	const ports = entryPorts(placement);
	const open = openEntries(placement, ports);
	// The last runs of earlier routes into the same successor, which this one may join to share
	// their entry where its own would cost a detour: those heading its way, at or past where it
	// can leave its predecessor.
	const joins = (arriving.get(dependency.to) ?? []).filter((segment) => {
		const direction = routeDirection(segment);
		return (
			routing.lastRuns.has(segment) &&
			segment.from.x >= placement.leaves - 0.5 &&
			(direction % 2 === 0 || (direction === 1) === below)
		);
	});
	// The first runs of earlier routes out of the same predecessor, and where they leave it.
	const trunks = (leaving.get(dependency.from) ?? []).filter((segment) =>
		routing.firstRuns.has(segment),
	);
	const trunkPorts = new Map(
		trunks.map((segment): [string, RoutePort] => {
			const direction = routeDirection(segment);
			const away = direction % 2 === 1 && (direction === 1) !== below;
			return [
				`${segment.from.x},${segment.from.y},${direction}`,
				{ ...segment.from, direction, cost: away ? AWAY_COST : 0 },
			];
		}),
	);
	// Arrowheads and reserved entries grow as routes land.
	const fixed = fixedObstacles(placement);
	const others = (id: string) => id !== dependency.from && id !== dependency.to;
	const routeRequest: RouteRequest = {
		sources: routeSources(placement, trunkPorts),
		targets: open,
		obstacles: [
			...fixed,
			...keepOuts.map((head) => (head.from === dependency.from ? head.arrowhead : head.keepOut)),
			...[...routing.pending.keys()].flatMap((id) =>
				id === dependency.to
					? []
					: reservedEntries(routing, id).map((box) => ({ box, clearance: 0 })),
			),
		],
		// Going back starts a short jog behind the predecessor's start, or before an earlier
		// successor's.
		behind:
			Math.min(source.left, target.left - ROUTE_APPROACH - BAR_SIDE_CLEARANCE - ROUTE_SEPARATION) -
			FORWARD_SLACK,
		lanes: routing.lanes,
		denseLanes: routing.denseLanes,
		routed: routing.routed,
		kin: new Set([...(leaving.get(dependency.from) ?? []), ...(arriving.get(dependency.to) ?? [])]),
		lastRuns: routing.lastRuns,
		trunks: new Set(trunks),
		pastTrunk: new Map(
			keepOuts.flatMap((head) =>
				head.from === dependency.from ? [[head.keepOut, head.trunk] as const] : [],
			),
		),
		edges: routing.bars.flatMap(([id, box]) => (others(id) ? [box] : [])),
		...(chart.forward
			? {
					sides: routing.bars.flatMap(([id, box]) => (others(id) ? [box] : [])),
					besides: routing.bars.flatMap(([id, box]) => (between(placement, id) ? [box] : [])),
				}
			: {}),
		top: chart.rowsTop + 1,
		bottom: chart.rowsBottom - 1,
		budget: own,
		kinkBudget: routing.kinkBudget,
	};
	const alone = searchRoute(placement, fixed, routeRequest);
	const shared = joinedRoute(placement, fixed, routeRequest, open, joins, alone);
	const merged = shared && joined(shared, joins);
	const chosen = merged && !doublesBack(merged) ? merged : alone;
	const searched =
		chosen && (chart.forward ? onToStart(placement, routeRequest, open, chosen) : chosen);
	pool.remaining -= granted - own.remaining;
	return searched ?? corridorFallback(placement, trunks);
}

function startPlacement(routing: Routing, dependency: Dependency): Placement {
	const { chart, markBoxes, rowOf } = routing;
	const source = markBoxes.get(dependency.from)!;
	const sourceMilestone = chart.schedules.get(dependency.from)!.milestone;
	return {
		routing,
		dependency,
		source,
		target: markBoxes.get(dependency.to)!,
		sourceMilestone,
		targetMilestone: chart.schedules.get(dependency.to)!.milestone,
		below: rowOf.get(dependency.to)! > rowOf.get(dependency.from)!,
		taken: routing.entries.get(dependency.to) ?? [],
		// Where it can leave its predecessor, from which earlier arrivals' last runs are worth joining.
		leaves: sourceMilestone
			? center(source) - (source.right - source.left) / 4
			: Math.max(source.left + 2, source.right - EXIT_INSETS.at(-1)!),
	};
}

function corridorFallback(placement: Placement, trunks: readonly RouteSegment[]): RoutePoint[] {
	const { routing, dependency } = placement;
	const { chart, markBoxes, rowOf } = routing;
	routing.corridors += 1;
	const fallback = corridorRoute({
		marks: chart.clear
			? [...markBoxes].flatMap(([id, box]) =>
					id !== dependency.from && id !== dependency.to ? [box] : [],
				)
			: [],
		source: placement.source,
		sourceMilestone: placement.sourceMilestone,
		sourceRow: chart.rows[rowOf.get(dependency.from)!]!,
		target: placement.target,
		targetMilestone: placement.targetMilestone,
		rowsTop: chart.rowsTop,
		rowsBottom: chart.rowsBottom,
		routed: routing.routed,
		heads: routing.heads.map((head) => head.keepOut),
		taken: placement.taken,
		siblings: new Set(trunks),
	});
	routing.fallbacks.add(fallback);
	return fallback;
}

/** Place every dependency in order, each around the ones before it. */
export function placeAll(routing: Routing): void {
	routing.dependencies.forEach((dependency, index) => {
		const points = placeRoute(routing, dependency);
		routing.placed[index] = points;
		addRoute(routing, dependency, points);
	});
}
