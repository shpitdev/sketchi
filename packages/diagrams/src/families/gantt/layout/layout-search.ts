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

const ROW_HEIGHT = 44;
const ROOMY_ROWS = [12, 24];
const ROOMY_CONFLICTS = 4;

/** Deterministic, so tests can bound it. */
export interface GanttRoutingWork {
	readonly layouts: number;
	readonly placements: number;
	readonly expansions: number;
	readonly corridors: number;
	readonly conflicts: number;
}

export interface GanttLayout {
	readonly diagram: GanttDiagram;
	readonly placed: PlacedGantt;
	readonly work: GanttRoutingWork;
}

interface LayoutTry {
	readonly chart: Chart;
	readonly markBoxes: ReadonlyMap<string, Box>;
	readonly routes: readonly DependencyRoute[];
	readonly work: GanttRoutingWork;
	readonly crossings: number;
	readonly findings: Findings;
	readonly clear: boolean;
}

interface Findings {
	readonly conflicts: number;
	readonly fallbacks: number;
	readonly detours: number;
	readonly kinks: number;
	readonly jogs: number;
	readonly traces: number;
}

/**
 * A zig-zag's middle run shorter than JOG_LENGTH reads as a port jog within JOG_REACH of a route's
 * end: about 90 px in the delivered PNG, which draws the scene about twice its size.
 */
const JOG_LENGTH = 40;
const JOG_REACH = 46;
const FINDING_TOLERANCE = 1;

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

function noWorse(forward: LayoutTry, earlier: LayoutTry): boolean {
	const kinds = Object.keys(forward.findings) as (keyof Findings)[];
	const total = (findings: Findings) => kinds.reduce((sum, kind) => sum + findings[kind], 0);
	return (
		forward.crossings <= earlier.crossings &&
		total(forward.findings) <= total(earlier.findings) &&
		kinds.every((kind) => forward.findings[kind] <= earlier.findings[kind] + FINDING_TOLERANCE)
	);
}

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

function clean(layout: LayoutTry): boolean {
	return layout.crossings === 0 && Object.values(layout.findings).every((count) => count === 0);
}

const FORWARD: Choices = { forward: true, clear: true };
const EARLIER: Choices = { forward: false, clear: false };
const EARLIER_CLEAR: Choices = { forward: false, clear: true };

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
