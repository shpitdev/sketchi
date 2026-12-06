/**
 * Gantt dependency routes: placing each dependency's elbow arrow around the chart's marks and
 * the routes before it, reordering arrivals, repairing conflicts, and drawing the arrows.
 */
import { type CanvasConnectorElement as ArrowSceneElement } from "@sketchi/drawing";
import {
	ROUTE_APPROACH,
	ROUTE_SEPARATION,
	ROUTE_BUDGET,
	ROUTE_CHART_BUDGET,
	ROUTE_CHART_BUDGET_PER_ROUTE,
	ROUTE_KINK_BUDGET,
	ROUTE_KINK_BUDGET_PER_ROUTE,
	ROUTE_LEAD,
	ROUTE_VERTICAL_APPROACH,
	SIDE_DISTANCE,
	routeApproach,
	routeHead,
	routeKinkCost,
	routeOrthogonal,
	routeSegments,
	type RouteDirection,
	type RouteObstacle,
	type RoutePoint,
	type RoutePort,
	type RouteRequest,
	type RouteSegment,
} from "./routing";
import {
	AWAY_COST,
	BAR_CLEARANCE,
	BAR_SIDE_CLEARANCE,
	ELBOW_RUN,
	ENTRY_INSETS,
	EXIT_INSETS,
	FORWARD_SLACK,
	HEAD_CLEARANCE,
	HEAD_KEEP_OUT,
	JOIN_BUDGET,
	JOIN_BUDGET_PER_ROUTE,
	JOIN_SEARCH,
	REORDER_BEND_COST,
	REORDER_CROSSING_COST,
	REORDER_DETOUR,
	REPAIR_BUDGET,
	REPAIR_PASSES,
	RIGHT_EXIT_WIDTH,
	SHORT_LEAD,
	SIDE_ENTRY_OFFSET,
	boundsSides,
	conflictHead,
	corridorRoute,
	diamondCross,
	doublesBack,
	inscribed,
	joinPorts,
	joined,
	outlinePorts,
	routeConflicts,
	routeDirection,
	runsBeside,
	runsCross,
	segmentEnters,
	sourcePorts,
	targetPorts,
} from "./dependency-routes";
import type { Box, Chart } from "./render";

const ARROW_COLOR = "#5c5345";
/** The date column ends this far left of the plot. */
export const COLUMN_GAP = 16;
/**
 * Columns where a route passes straight beside a bar: as close as it may and, laid out `forward`,
 * well clear of its end.
 */
function besideBar(box: Box, forward: boolean): number[] {
	const close = [box.left - BAR_SIDE_CLEARANCE, box.right + BAR_SIDE_CLEARANCE];
	return forward ? [box.left - SIDE_DISTANCE, ...close, box.right + SIDE_DISTANCE] : close;
}
/** A route keeps this far off its own predecessor and successor, but for its runs out of and into them. */
const OWN_CLEARANCE = 3;
/** Arrivals through a bar's top or bottom stay this far from where its own dependencies leave. */
const EXIT_SPACING = 8;
/** Entry points into one task stay this far apart, so arrowheads never stack. */
const ENTRY_SPACING = 11;
/** Arrow shafts and heads keep this far from the Today line. */
export const TODAY_CLEARANCE = 5;
/**
 * Excalidraw sizes an arrowhead by its last run, so a dependency ends in a run
 * of its entry's approach length and heads draw alike.
 */
function withArrowheadRun(points: readonly RoutePoint[]): RoutePoint[] {
	const end = points.at(-1)!;
	const before = points.at(-2)!;
	const length = Math.abs(end.x - before.x) + Math.abs(end.y - before.y);
	const run = arrowheadRun(points);
	if (length <= run + 1) return [...points];
	const ratio = run / length;
	return [
		...points.slice(0, -1),
		{ x: end.x + (before.x - end.x) * ratio, y: end.y + (before.y - end.y) * ratio },
		end,
	];
}

/** The length of a route's final run that its arrowhead covers. */
function arrowheadRun(points: readonly RoutePoint[]): number {
	const end = points.at(-1)!;
	const before = points.at(-2)!;
	return Math.abs(end.y - before.y) < 0.01 ? ROUTE_APPROACH : ROUTE_VERTICAL_APPROACH;
}

/** Lanes in a gutter: its middle, then either side; when those fill, closer ones between. */
const LANE_OFFSETS = [0, -6, 6];
const DENSE_LANE_OFFSETS = [-3, 3];

export function round(value: number): number {
	return Math.round(value * 100) / 100;
}

/** A task id with `%` and `:` escaped, so a dependency's two ids never run together. */
function escapeId(id: string): string {
	return id.replaceAll("%", "%25").replaceAll(":", "%3A");
}

/** A dependency, in the order routes are placed. */
interface Dependency {
	readonly from: string;
	readonly to: string;
	readonly taskIndex: number;
	readonly order: number;
}

/**
 * Each arrowhead, and a longer stretch behind a side entry's, that other routes keep out of, by
 * the predecessor whose route it ends: that predecessor's other routes keep out of the
 * arrowhead alone while they share its trunk.
 */
interface HeadKeepOut {
	readonly from: string;
	readonly trunk: RouteSegment;
	readonly keepOut: RouteObstacle;
	readonly arrowhead: RouteObstacle;
}

/** A layout's dependencies: the routes placed so far, what later routes avoid, and the work spent. */
export interface Routing {
	readonly chart: Chart;
	readonly markBoxes: ReadonlyMap<string, Box>;
	readonly bars: readonly (readonly [string, Box])[];
	readonly rowOf: ReadonlyMap<string, number>;
	readonly gutters: readonly number[];
	readonly lanes: readonly number[];
	readonly denseLanes: readonly number[];
	readonly dependencies: readonly Dependency[];
	/** Dependencies stay in the plot. */
	readonly obstacles: readonly RouteObstacle[];
	/** Today's line counts as a route, so no dependency runs along it; crossing it is fine. */
	readonly todayRoute: readonly RouteSegment[];
	/** Every placed route, by its index in `dependencies`; what later routes avoid derives from them. */
	readonly placed: (RoutePoint[] | undefined)[];
	readonly routed: RouteSegment[];
	readonly entries: Map<string, RoutePoint[]>;
	/** Routes out of one predecessor, or into one successor, may run beside each other. */
	readonly leaving: Map<string, RouteSegment[]>;
	readonly arriving: Map<string, RouteSegment[]>;
	readonly heads: HeadKeepOut[];
	readonly keepOuts: HeadKeepOut[];
	readonly lastRuns: Set<RouteSegment>;
	readonly firstRuns: Set<RouteSegment>;
	/** Each task's left entry stays free for its own dependencies until they are all routed. */
	readonly pending: Map<string, number>;
	/** Milestones whose arrivals take the entries above and below their left vertex first. */
	readonly split: Set<string>;
	/** Which way each task's own dependencies leave it: down to successors below, up to those above. */
	readonly exitSides: ReadonlyMap<string, ReadonlySet<RouteDirection>>;
	/** Routes the search found no way for, drawn down the corridor instead. */
	readonly fallbacks: WeakSet<RoutePoint[]>;
	// Routing work is bounded per route and per chart; past either, routes take the corridor.
	readonly chartBudget: number;
	readonly budget: { remaining: number };
	readonly kinkChartBudget: number;
	readonly kinkBudget: { remaining: number };
	readonly joinChartBudget: number;
	readonly joinBudget: { remaining: number };
	/** Repairs draw on their own budget, so a chart that spent its own can still clear a conflict. */
	readonly repairBudget: { remaining: number };
	placements: number;
	corridors: number;
	reroutes: number;
	/** How often each route has been replaced by a repair. */
	readonly versions: number[];
}

export function startRouting(chart: Chart, markBoxes: ReadonlyMap<string, Box>): Routing {
	const { rows, schedules, todayX, rowsTop, rowsBottom } = chart;
	const rowOf = new Map(
		rows.flatMap((row, index) => (row.task ? [[row.task.task.id, index] as const] : [])),
	);
	// Dependencies: elbow arrows from each predecessor's end into its successor's start.
	const dependencies = chart.diagram.tasks
		.flatMap((task, taskIndex) =>
			(task.dependsOn ?? []).map((from, order) => ({ from, to: task.id, taskIndex, order })),
		)
		.toSorted(
			(a, b) =>
				Math.abs(rowOf.get(a.to)! - rowOf.get(a.from)!) -
					Math.abs(rowOf.get(b.to)! - rowOf.get(b.from)!) ||
				rowOf.get(a.to)! - rowOf.get(b.to)! ||
				rowOf.get(a.from)! - rowOf.get(b.from)! ||
				a.taskIndex - b.taskIndex ||
				a.order - b.order,
		);
	const todayRoute: RouteSegment[] =
		todayX === undefined
			? []
			: [{ from: { x: todayX, y: rowsTop }, to: { x: todayX, y: rowsBottom } }];
	const chartBudget = Math.min(
		ROUTE_CHART_BUDGET,
		Math.max(ROUTE_BUDGET, dependencies.length * ROUTE_CHART_BUDGET_PER_ROUTE),
	);
	const kinkChartBudget = Math.min(
		ROUTE_KINK_BUDGET,
		dependencies.length * ROUTE_KINK_BUDGET_PER_ROUTE,
	);
	const joinChartBudget = Math.min(JOIN_BUDGET, dependencies.length * JOIN_BUDGET_PER_ROUTE);
	const exitSides = new Map<string, Set<RouteDirection>>();
	for (const { from, to } of dependencies)
		exitSides.set(
			from,
			(exitSides.get(from) ?? new Set()).add(rowOf.get(to)! > rowOf.get(from)! ? 1 : 3),
		);
	const gutters = rows.slice(1).map((row) => row.top);
	const routing: Routing = {
		chart,
		markBoxes,
		bars: [...markBoxes].filter(([id]) => !schedules.get(id)!.milestone),
		rowOf,
		gutters,
		lanes: gutters.flatMap((gutter) => LANE_OFFSETS.map((offset) => gutter + offset)),
		denseLanes: rows
			.slice(1)
			.flatMap((row) => [...LANE_OFFSETS, ...DENSE_LANE_OFFSETS].map((offset) => row.top + offset)),
		dependencies,
		obstacles: [
			{
				box: {
					left: chart.columnLeft - 2 * COLUMN_GAP,
					right: -2,
					top: rowsTop,
					bottom: rowsBottom,
				},
				clearance: 0,
			},
		],
		todayRoute,
		placed: dependencies.map(() => undefined),
		routed: [...todayRoute],
		entries: new Map(),
		leaving: new Map(),
		arriving: new Map(),
		heads: [],
		keepOuts: [],
		lastRuns: new Set(),
		firstRuns: new Set(),
		pending: new Map(),
		split: new Set(),
		exitSides,
		fallbacks: new WeakSet(),
		chartBudget,
		budget: { remaining: chartBudget },
		kinkChartBudget,
		kinkBudget: { remaining: kinkChartBudget },
		joinChartBudget,
		joinBudget: { remaining: joinChartBudget },
		repairBudget: { remaining: REPAIR_BUDGET },
		placements: 0,
		corridors: 0,
		reroutes: 0,
		versions: dependencies.map(() => 0),
	};
	rebuildRoutes(routing);
	return routing;
}

function addRoute(routing: Routing, dependency: Dependency, points: RoutePoint[]): void {
	const { leaving, arriving, pending, entries } = routing;
	const segments = routeSegments(points);
	routing.routed.push(...segments);
	routing.lastRuns.add(segments.at(-1)!);
	routing.firstRuns.add(segments[0]!);
	leaving.set(dependency.from, [...(leaving.get(dependency.from) ?? []), ...segments]);
	arriving.set(dependency.to, [...(arriving.get(dependency.to) ?? []), ...segments]);
	const arrowhead = { box: conflictHead(points, true), clearance: 0 };
	routing.heads.push({
		from: dependency.from,
		trunk: segments[0]!,
		keepOut: { box: conflictHead(points), clearance: 0 },
		arrowhead,
	});
	routing.keepOuts.push({
		from: dependency.from,
		trunk: segments[0]!,
		keepOut: {
			box: routeHead(
				points,
				Math.abs(points.at(-1)!.y - points.at(-2)!.y) < 0.01
					? HEAD_KEEP_OUT
					: ROUTE_VERTICAL_APPROACH,
				HEAD_CLEARANCE,
			),
			clearance: 0,
		},
		arrowhead,
	});
	pending.set(dependency.to, pending.get(dependency.to)! - 1);
	entries.set(dependency.to, [...(entries.get(dependency.to) ?? []), points.at(-1)!]);
}

/** Derive what routes avoid from the placed routes alone. */
function rebuildRoutes(routing: Routing): void {
	const { dependencies, pending } = routing;
	routing.routed.splice(0, routing.routed.length, ...routing.todayRoute);
	for (const store of [routing.entries, routing.leaving, routing.arriving, pending]) store.clear();
	routing.heads.length = 0;
	routing.keepOuts.length = 0;
	routing.lastRuns.clear();
	routing.firstRuns.clear();
	for (const dependency of dependencies)
		pending.set(dependency.to, (pending.get(dependency.to) ?? 0) + 1);
	dependencies.forEach((dependency, index) => {
		const points = routing.placed[index];
		if (points) addRoute(routing, dependency, points);
	});
}

/**
 * A task keeps as many of its side entries free as it still awaits dependencies: no other
 * route, its own departing ones included, runs through where those arrowheads will land.
 */
function reservedEntries(routing: Routing, id: string): Box[] {
	const count = routing.pending.get(id) ?? 0;
	if (count <= 0) return [];
	const box = routing.markBoxes.get(id)!;
	const middle = (box.top + box.bottom) / 2;
	const quarter = (box.right - box.left) / 4;
	const milestone = routing.chart.schedules.get(id)!.milestone;
	const sides = milestone
		? [
				{ x: box.left, y: middle },
				{ x: box.left + quarter, y: middle - quarter },
				{ x: box.left + quarter, y: middle + quarter },
			]
		: [0, -SIDE_ENTRY_OFFSET, SIDE_ENTRY_OFFSET].map((offset) => ({
				x: box.left,
				y: middle + offset,
			}));
	const taken = routing.entries.get(id) ?? [];
	// With more than one arrival, the entries above and below the middle come first.
	const [middleSide, ...besides] = sides;
	return (count + taken.length > 1 ? [...besides, middleSide!] : sides)
		.filter((side) => taken.every((point) => Math.hypot(point.x - side.x, point.y - side.y) >= 3))
		.slice(0, count)
		.map((side) => ({
			left: side.x - ROUTE_APPROACH - HEAD_CLEARANCE,
			// Into a diamond too, so its own departures cannot leave through an awaited entry.
			right: side.x + (milestone ? HEAD_CLEARANCE : 0),
			top: side.y - HEAD_CLEARANCE,
			bottom: side.y + HEAD_CLEARANCE,
		}));
}

/** One dependency being placed, and what its search reads about its two ends. */
interface Placement {
	readonly routing: Routing;
	readonly dependency: Dependency;
	readonly source: Box;
	readonly target: Box;
	readonly sourceMilestone: boolean;
	readonly targetMilestone: boolean;
	/** Whether the successor's row lies below the predecessor's. */
	readonly below: boolean;
	/** Where earlier arrivals enter the successor. */
	readonly taken: readonly RoutePoint[];
	/** How far left the route can leave its predecessor. */
	readonly leaves: number;
}

function center(box: Box): number {
	return (box.left + box.right) / 2;
}

/** Whether a task's row lies strictly between the predecessor's and the successor's. */
function between({ routing: { rowOf }, dependency }: Placement, id: string): boolean {
	return (
		(rowOf.get(id)! - rowOf.get(dependency.from)!) * (rowOf.get(dependency.to)! - rowOf.get(id)!) >
		0
	);
}

function clearOfToday(todayX: number | undefined, port: RoutePort): boolean {
	return (
		todayX === undefined ||
		(port.direction % 2 === 0
			? todayX < port.x - ROUTE_APPROACH - TODAY_CLEARANCE || todayX > port.x + TODAY_CLEARANCE
			: Math.abs(port.x - todayX) >= TODAY_CLEARANCE)
	);
}

function apart(taken: readonly RoutePoint[], port: RoutePort, distance: number): boolean {
	return taken.every((point) => Math.hypot(point.x - port.x, point.y - port.y) >= distance);
}

/** Whether a new arrowhead keeps clear of every earlier route. */
function headClear(routed: readonly RouteSegment[], port: RoutePort): boolean {
	const approach = routeApproach(port.direction);
	const head = routeHead(
		[
			{
				x: port.x - (port.direction === 0 ? approach : 0),
				y: port.y - (port.direction === 1 ? approach : port.direction === 3 ? -approach : 0),
			},
			port,
		],
		approach,
		HEAD_CLEARANCE,
	);
	return !routed.some((segment) => segmentEnters(segment, head));
}

/** Whether an arrival leaves room for the successor's first exits through its top or bottom. */
function clearOfExits(exits: readonly RoutePort[], port: RoutePort): boolean {
	// A side entry's arrowhead keeps clear of where the successor's exits leave it, which on a
	// short bar sit close to its start.
	if (port.direction % 2 === 0) {
		const head = conflictHead([{ x: port.x - ROUTE_APPROACH, y: port.y }, port]);
		return exits.every(
			(exit) =>
				!segmentEnters(
					{
						from: exit,
						to: { x: exit.x, y: exit.y + (exit.direction === 1 ? 1 : -1) * ROUTE_LEAD },
					},
					head,
				),
		);
	}
	// An exit down through the bottom meets an arrival up into it, and likewise at the top.
	return exits.every(
		(exit) =>
			exit.direction !== (port.direction + 2) % 4 || Math.abs(exit.x - port.x) >= EXIT_SPACING,
	);
}

/** Where the successor may be entered, each dependency at its own point clear of the others and of Today. */
function entryPorts(placement: Placement): RoutePort[] {
	const { routing, dependency, source, target, sourceMilestone, targetMilestone, below } =
		placement;
	return targetPorts(
		target,
		targetMilestone,
		below,
		// Straight below or above the predecessor's diamond, or, near the successor's start, below
		// or above where a route out of its bar's right end turns, so a successor starting at the
		// bar's end takes one elbow. A diamond is also entered on its edge beside a bar in the rows
		// between that a route drops past, however near that bar ends to its vertex.
		targetMilestone
			? [
					...(sourceMilestone ? [center(source)] : []),
					...[...routing.markBoxes].flatMap(([id, box]) =>
						routing.chart.forward && between(placement, id)
							? besideBar(box, routing.chart.forward)
							: [],
					),
				]
			: sourceMilestone
				? [center(source)]
				: source.right - source.left >= RIGHT_EXIT_WIDTH &&
					  source.right + ROUTE_LEAD <= target.left + ENTRY_INSETS.at(-1)!
					? [source.right + ROUTE_LEAD]
					: [],
		(routing.pending.get(dependency.to)! > 1 || placement.taken.length > 0) &&
			(!targetMilestone || routing.split.has(dependency.to)),
	);
}

/**
 * The entries a route may take, from the first tier that has any. When every usual entry is
 * taken, a successor is entered anywhere along its outline that keeps clear; then arrowheads may
 * crowd one another, before any lands on a route.
 */
function openEntries(placement: Placement, ports: readonly RoutePort[]): readonly RoutePort[] {
	const { routing, dependency, target, targetMilestone, below, taken } = placement;
	const { todayX } = routing.chart;
	const { routed } = routing;
	// Arrivals through the top or bottom leave room for the successor's first exit there.
	const exits = [...(routing.exitSides.get(dependency.to) ?? [])].flatMap(
		(direction) =>
			sourcePorts(target, targetMilestone, direction === 1).find(
				(port) => port.direction === direction,
			) ?? [],
	);
	const outline = outlinePorts(target, targetMilestone, below);
	const tiers: [readonly RoutePort[], (port: RoutePort) => boolean][] = [
		[
			ports,
			(port) =>
				clearOfToday(todayX, port) &&
				apart(taken, port, ENTRY_SPACING) &&
				headClear(routed, port) &&
				clearOfExits(exits, port),
		],
		[
			ports,
			(port) =>
				clearOfToday(todayX, port) &&
				apart(taken, port, SIDE_ENTRY_OFFSET - 1) &&
				headClear(routed, port) &&
				clearOfExits(exits, port),
		],
		[
			outline,
			(port) =>
				clearOfToday(todayX, port) &&
				apart(taken, port, 3) &&
				headClear(routed, port) &&
				clearOfExits(exits, port),
		],
		[
			ports,
			(port) => clearOfToday(todayX, port) && apart(taken, port, 1) && headClear(routed, port),
		],
		[ports, (port) => apart(taken, port, 1) && headClear(routed, port)],
		[outline, (port) => apart(taken, port, 1) && headClear(routed, port)],
	];
	return (
		tiers
			.map(([candidates, usable]) => candidates.filter(usable))
			.find((usable) => usable.length > 0) ?? ports
	);
}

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
function placeRoute(routing: Routing, dependency: Dependency, pool = routing.budget): RoutePoint[] {
	const { chart, markBoxes, rowOf, keepOuts, leaving, arriving } = routing;
	routing.placements += 1;
	const granted = Math.min(ROUTE_BUDGET, pool.remaining);
	const own = { remaining: granted };
	const source = markBoxes.get(dependency.from)!;
	const sourceMilestone = chart.schedules.get(dependency.from)!.milestone;
	const placement: Placement = {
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
	const { target, below } = placement;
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
	if (searched) return searched;
	routing.corridors += 1;
	const fallback = corridorRoute({
		marks: chart.clear ? [...markBoxes].flatMap(([id, box]) => (others(id) ? [box] : [])) : [],
		source,
		sourceMilestone,
		sourceRow: chart.rows[rowOf.get(dependency.from)!]!,
		target,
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

export function dependencyArrows({ dependencies, placed }: Routing): ArrowSceneElement[] {
	return dependencies.map((dependency, index) => {
		const id = `gantt:dependency:${escapeId(dependency.from)}:${escapeId(dependency.to)}`;
		const [first, ...rest] = withArrowheadRun(placed[index]!).map((point) => ({
			x: round(point.x),
			y: round(point.y),
		}));
		return {
			type: "arrow",
			id,
			edgeId: id,
			sourceNodeId: `gantt:task:${dependency.from}`,
			targetNodeId: `gantt:task:${dependency.to}`,
			points: [first!, ...rest],
			strokeColor: ARROW_COLOR,
			strokeWidth: 1,
			roughness: 0,
			endArrowhead: "triangle",
		};
	});
}
