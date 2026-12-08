import { ROUTE_VERTICAL_APPROACH } from "../../../orthogonal-routes/search-grid";
import {
	ROUTE_BUDGET,
	ROUTE_CHART_BUDGET,
	ROUTE_CHART_BUDGET_PER_ROUTE,
	ROUTE_KINK_BUDGET,
	ROUTE_KINK_BUDGET_PER_ROUTE,
	routeHead,
	routeSegments,
} from "../../../orthogonal-routes/route-orthogonal";
import type {
	RouteDirection,
	RouteObstacle,
	RoutePoint,
	RouteSegment,
} from "../../../orthogonal-routes/route-types";
import { COLUMN_GAP, type Box, type Chart } from "../chart-plan";
import { HEAD_CLEARANCE, HEAD_KEEP_OUT, conflictHead } from "./route-conflicts";
import { JOIN_BUDGET, JOIN_BUDGET_PER_ROUTE } from "./task-ports";

export const REPAIR_BUDGET = 48_000;

const LANE_OFFSETS = [0, -6, 6];
const DENSE_LANE_OFFSETS = [-3, 3];

export interface Dependency {
	readonly from: string;
	readonly to: string;
	readonly taskIndex: number;
	readonly order: number;
}

export interface DependencyRoute {
	readonly from: string;
	readonly to: string;
	readonly points: RoutePoint[];
}

interface HeadKeepOut {
	readonly from: string;
	readonly trunk: RouteSegment;
	readonly keepOut: RouteObstacle;
	readonly arrowhead: RouteObstacle;
}

export interface Routing {
	readonly chart: Chart;
	readonly markBoxes: ReadonlyMap<string, Box>;
	readonly bars: readonly (readonly [string, Box])[];
	readonly rowOf: ReadonlyMap<string, number>;
	readonly gutters: readonly number[];
	readonly lanes: readonly number[];
	readonly denseLanes: readonly number[];
	readonly dependencies: readonly Dependency[];
	readonly obstacles: readonly RouteObstacle[];
	/** Today's line counts as a route, so no dependency runs along it; crossing it is fine. */
	readonly todayRoute: readonly RouteSegment[];
	readonly placed: (RoutePoint[] | undefined)[];
	readonly routed: RouteSegment[];
	readonly entries: Map<string, RoutePoint[]>;
	readonly leaving: Map<string, RouteSegment[]>;
	readonly arriving: Map<string, RouteSegment[]>;
	readonly heads: HeadKeepOut[];
	readonly keepOuts: HeadKeepOut[];
	readonly lastRuns: Set<RouteSegment>;
	readonly firstRuns: Set<RouteSegment>;
	readonly pending: Map<string, number>;
	readonly split: Set<string>;
	readonly exitSides: ReadonlyMap<string, ReadonlySet<RouteDirection>>;
	readonly fallbacks: WeakSet<RoutePoint[]>;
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
	readonly versions: number[];
}

export function startRouting(chart: Chart, markBoxes: ReadonlyMap<string, Box>): Routing {
	const { rows, schedules, todayX, rowsTop, rowsBottom } = chart;
	const rowOf = new Map(
		rows.flatMap((row, index) => (row.task ? [[row.task.task.id, index] as const] : [])),
	);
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

export function addRoute(routing: Routing, dependency: Dependency, points: RoutePoint[]): void {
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

export function rebuildRoutes(routing: Routing): void {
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

export interface Placement {
	readonly routing: Routing;
	readonly dependency: Dependency;
	readonly source: Box;
	readonly target: Box;
	readonly sourceMilestone: boolean;
	readonly targetMilestone: boolean;
	readonly below: boolean;
	readonly taken: readonly RoutePoint[];
	readonly leaves: number;
}

export function between({ routing: { rowOf }, dependency }: Placement, id: string): boolean {
	return (
		(rowOf.get(id)! - rowOf.get(dependency.from)!) * (rowOf.get(dependency.to)! - rowOf.get(id)!) >
		0
	);
}
