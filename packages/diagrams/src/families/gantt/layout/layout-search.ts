import { KINK_LENGTH, SIDE_DISTANCE } from "../../orthogonal-routes/search-grid";
import { routeSegments } from "../../orthogonal-routes/route-orthogonal";
import type { RoutePoint } from "../../orthogonal-routes/route-types";
import type { GanttDiagram } from "../document";
import { planChart, taskMarkBoxes, type Box, type Chart, type Choices } from "./chart-plan";
import { kinOf, crossingsOf, reorderArrivals, repairConflicts } from "./dependency-routes/repair";
import { placeAll } from "./dependency-routes/place-route";
import { doublesBack, routeConflicts } from "./dependency-routes/route-conflicts";
import {
	REPAIR_BUDGET,
	startRouting,
	type DependencyRoute,
	type Routing,
} from "./dependency-routes/routing-state";
import { BAR_CLEARANCE, BAR_SIDE_CLEARANCE } from "./dependency-routes/corridor-route";
import { placeGanttChart, type PlacedGantt } from "./place-chart";

/** A task row; bars sit in its middle and dependencies run in the gutters between rows. */
const ROW_HEIGHT = 44;
/** Extra row height for the layouts tried when routes still meet, roomiest last. */
const ROOMY_ROWS = [12, 24];
const ROOMY_CONFLICTS = 4;

/** The routing work one Gantt layout spent: deterministic, so tests can bound it. */
export interface GanttRoutingWork {
	/** Layouts tried: a crowded chart whose routes still meet is laid out again with roomier rows. */
	readonly layouts: number;
	/** Dependencies routed, rerouted ones included. */
	readonly placements: number;
	/** Search steps spent across every route. */
	readonly expansions: number;
	/** Routes that took the corridor fallback. */
	readonly corridors: number;
	/** Runs left through another route's arrowhead or along another route, in the layout kept. */
	readonly conflicts: number;
}

export interface GanttLayout {
	readonly diagram: GanttDiagram;
	readonly placed: PlacedGantt;
	readonly work: GanttRoutingWork;
}

/** A layout tried, with how its routes read: how often they cross, and what else a reader would flag. */
interface LayoutTry {
	readonly chart: Chart;
	readonly markBoxes: ReadonlyMap<string, Box>;
	readonly routes: readonly DependencyRoute[];
	readonly work: GanttRoutingWork;
	readonly crossings: number;
	readonly findings: Findings;
	/** Whether every run keeps a bar's clearance from the marks it passes but doesn't connect to. */
	readonly clear: boolean;
}

/** What a reader would flag in a layout's routes, by kind. */
interface Findings {
	/** Runs through another's arrowhead or along another route. */
	readonly conflicts: number;
	/** Routes the search found no way for, drawn down the corridor. */
	readonly fallbacks: number;
	/** Routes that double back. */
	readonly detours: number;
	/** Short runs between turns, away from a route's ends. */
	readonly kinks: number;
	/** Zig-zags beside a route's ends. */
	readonly jogs: number;
	/** Runs beside the end of a bar a route doesn't connect to, closer than SIDE_DISTANCE. */
	readonly traces: number;
}

/**
 * A zig-zag's middle run shorter than JOG_LENGTH reads as a port jog within JOG_REACH of a route's
 * end: about 90 px in the delivered PNG, which draws the scene about twice its size.
 */
const JOG_LENGTH = 40;
const JOG_REACH = 46;
/** A forward layout may draw this many more findings of one kind than the earlier way, no more in all. */
const FINDING_TOLERANCE = 1;

/** What a reader would flag in a layout's routes. */
function findingsOf(
	routes: readonly { readonly from: string; readonly to: string; readonly points: RoutePoint[] }[],
	bars: readonly (readonly [string, Box])[],
	conflicts: number,
	fallbacks: WeakSet<RoutePoint[]>,
): Findings {
	let [detours, kinks, jogs, traces, corridor] = [0, 0, 0, 0, 0];
	for (const { from, to, points } of routes) {
		if (fallbacks.has(points)) corridor += 1;
		if (doublesBack(points)) detours += 1;
		const runs = routeSegments(points);
		const lengths = runs.map(({ from: a, to: b }) => Math.abs(b.x - a.x) + Math.abs(b.y - a.y));
		const total = lengths.reduce((sum, length) => sum + length, 0);
		let along = lengths[0] ?? 0;
		for (let index = 1; index < runs.length - 1; index += 1) {
			const length = lengths[index]!;
			const nearEnd = along <= JOG_REACH || total - along - length <= JOG_REACH;
			if (nearEnd && length < JOG_LENGTH) jogs += 1;
			else if (length < KINK_LENGTH) kinks += 1;
			along += length;
		}
		for (const { from: a, to: b } of runs) {
			if (Math.abs(a.x - b.x) >= 0.01) continue;
			for (const [id, box] of bars)
				if (
					id !== from &&
					id !== to &&
					Math.min(Math.abs(a.x - box.left), Math.abs(a.x - box.right)) < SIDE_DISTANCE - 0.01 &&
					Math.min(Math.max(a.y, b.y), box.bottom) - Math.max(Math.min(a.y, b.y), box.top) > 1
				)
					traces += 1;
		}
	}
	return { conflicts, fallbacks: corridor, detours, kinks, jogs, traces };
}

/**
 * Whether a forward layout reads no worse than the earlier one: its routes cross no more often,
 * and draw no more findings in all, and at most FINDING_TOLERANCE more of any one kind.
 */
function noWorse(forward: LayoutTry, earlier: LayoutTry): boolean {
	const kinds = Object.keys(forward.findings) as (keyof Findings)[];
	const total = (findings: Findings) => kinds.reduce((sum, kind) => sum + findings[kind], 0);
	return (
		forward.crossings <= earlier.crossings &&
		total(forward.findings) <= total(earlier.findings) &&
		kinds.every((kind) => forward.findings[kind] <= earlier.findings[kind] + FINDING_TOLERANCE)
	);
}

/**
 * Whether every run keeps BAR_SIDE_CLEARANCE beside, and BAR_CLEARANCE above and below, each bar
 * and diamond it passes but doesn't connect to.
 */
function keepsClear(
	routes: readonly { readonly from: string; readonly to: string; readonly points: RoutePoint[] }[],
	marks: ReadonlyMap<string, Box>,
): boolean {
	return routes.every(({ from, to, points }) =>
		routeSegments(points).every(({ from: a, to: b }) => {
			const vertical = Math.abs(a.x - b.x) < 0.01;
			return [...marks].every(([id, box]) => {
				if (id === from || id === to) return true;
				const shared = vertical
					? Math.min(Math.max(a.y, b.y), box.bottom) - Math.max(Math.min(a.y, b.y), box.top)
					: Math.min(Math.max(a.x, b.x), box.right) - Math.max(Math.min(a.x, b.x), box.left);
				if (shared <= 1) return true;
				const gap = vertical
					? Math.max(box.left - a.x, a.x - box.right)
					: Math.max(box.top - a.y, a.y - box.bottom);
				return gap >= (vertical ? BAR_SIDE_CLEARANCE : BAR_CLEARANCE) - 0.02;
			});
		}),
	);
}

/** Whether a layout's routes neither cross nor draw any finding. */
function clean(layout: LayoutTry): boolean {
	return layout.crossings === 0 && Object.values(layout.findings).every((count) => count === 0);
}

const FORWARD: Choices = { forward: true, clear: true };
const EARLIER: Choices = { forward: false, clear: false };
const EARLIER_CLEAR: Choices = { forward: false, clear: true };

/**
 * A Gantt chart's layout and the routing work it took. The chart is laid out forward first;
 * unless that layout reads clean, it is laid out the earlier way too, and again keeping clear of
 * every mark where that way runs too close to one. The forward layout is kept unless that earlier
 * one crosses less often or draws fewer findings. When the kept layout's routes still pass
 * another's arrowhead or lie along it, the chart is laid out again that way with roomier rows,
 * whose wider gutters hold more lanes, and the layout with the fewest such conflicts is kept.
 */
export function layoutGanttDiagram(diagram: GanttDiagram): GanttLayout {
	const tried: LayoutTry[] = [layoutAt(diagram, ROW_HEIGHT, FORWARD)];
	let best = tried[0]!;
	let choices = FORWARD;
	if (!clean(best)) {
		let earlier = layoutAt(diagram, ROW_HEIGHT, EARLIER);
		let earlierChoices = EARLIER;
		tried.push(earlier);
		if (!earlier.clear) {
			earlier = layoutAt(diagram, ROW_HEIGHT, EARLIER_CLEAR);
			earlierChoices = EARLIER_CLEAR;
			tried.push(earlier);
		}
		if (earlier.clear && !noWorse(best, earlier)) {
			best = earlier;
			choices = earlierChoices;
		}
	}
	for (const extra of ROOMY_ROWS) {
		// A few conflicts may clear with more room; a tangle of them would not, and costs a layout each.
		if (best.work.conflicts === 0 || best.work.conflicts > ROOMY_CONFLICTS) break;
		const roomier = layoutAt(diagram, ROW_HEIGHT + extra, choices);
		tried.push(roomier);
		if (roomier.work.conflicts < best.work.conflicts) best = roomier;
	}
	return {
		diagram,
		placed: placeGanttChart(best.chart, best.markBoxes, best.routes),
		work: {
			layouts: tried.length,
			placements: tried.reduce((sum, { work }) => sum + work.placements, 0),
			expansions: tried.reduce((sum, { work }) => sum + work.expansions, 0),
			corridors: best.work.corridors,
			conflicts: best.work.conflicts,
		},
	};
}

/**
 * One layout of a chart at a row height. Laid out `forward`, routes keep SIDE_DISTANCE clear of
 * the bars they pass, drop onto a diamond's edge past a bar near its vertex, join an earlier
 * arrival's last run rather than double back, and hook back to their successor's start; else they
 * route as before those choices, which the forward layout must not do worse than. Laid out
 * `clear`, fallback routes down the corridor keep a bar's clearance from every mark too.
 */
function layoutAt(diagram: GanttDiagram, rowHeight: number, choices: Choices): LayoutTry {
	const chart = planChart(diagram, rowHeight, choices);
	const markBoxes = taskMarkBoxes(chart);
	const routing = startRouting(chart, markBoxes);
	placeAll(routing);
	reorderArrivals(routing);
	repairConflicts(routing);
	return scoreLayout(routing);
}

function scoreLayout(routing: Routing): LayoutTry {
	const { chart, markBoxes, placed, dependencies } = routing;
	const conflicted = placed.reduce(
		(sum, points, index) =>
			sum +
			placed.reduce(
				(pairs, other, at) =>
					at === index
						? pairs
						: pairs + routeConflicts(points!, other!, kinOf(routing, index, at), true),
				0,
			),
		0,
	);
	const routes = placed.map((points, index) => ({ ...dependencies[index]!, points: points! }));
	return {
		chart,
		markBoxes,
		routes,
		crossings: placed.reduce((sum, _, index) => sum + crossingsOf(routing, index), 0) / 2,
		findings: findingsOf(routes, routing.bars, conflicted, routing.fallbacks),
		clear: keepsClear(routes, routing.markBoxes),
		work: {
			layouts: 1,
			placements: routing.placements,
			expansions:
				routing.chartBudget -
				routing.budget.remaining +
				REPAIR_BUDGET -
				routing.repairBudget.remaining +
				routing.kinkChartBudget -
				routing.kinkBudget.remaining +
				routing.joinChartBudget -
				routing.joinBudget.remaining,
			corridors: routing.corridors,
			conflicts: conflicted,
		},
	};
}
