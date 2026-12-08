import {
	type DiagramLayout,
	type ConnectionEdge,
	type RoutedEdge,
	type GroupLayout,
	type SettledLayout,
	type RoutingPolish,
	type LayoutDirection,
	type CompletedLayout,
} from "../layout-types";
import { routeLength } from "../route-geometry";
import {
	ROUTE_STUB_LENGTH,
	isSelfLoop,
	center,
	EDGE_NORMAL,
	FORWARD_SIDE,
	pointAwayFromEdge,
	pointOnEdge,
} from "../port-geometry";
import { AXIS_ALIGNED_EPSILON } from "@sketchi/drawing";
import { ACROSS_DIRECTION } from "../node-positions/rank-layout";
import { branches } from "../measure";
import { type GraphLayout } from "../topology";
import { type GraphInput } from "../graph-input";
import { layoutDiagram } from "../layout-attempt";
import {
	arrowCrossings,
	routesNoWorse,
	detouredLines,
	headCrossers,
	exportAspect,
} from "../layout-defects";
import { type GraphRenderOptions } from "../graph-options";
import {
	hookedRoutes,
	lowerScore,
	dippedArrivals,
	labelCrowding,
	drawnExtent,
} from "./polish-scores";

export function nodeFlow(
	diagram: GraphInput,
	groups: GroupLayout | undefined,
	nodeId: string,
): LayoutDirection {
	const group = groups?.groupOf.get(nodeId);
	return group !== undefined && groups!.across.has(group)
		? ACROSS_DIRECTION[diagram.layout.direction]
		: diagram.layout.direction;
}

export function branchVertices(direction: LayoutDirection): readonly ConnectionEdge[] {
	const [low, high]: readonly ConnectionEdge[] =
		direction === "TB" || direction === "BT" ? ["left", "right"] : ["top", "bottom"];
	return [low!, FORWARD_SIDE[direction], high!];
}

function leavesAway(route: RoutedEdge, side: ConnectionEdge): boolean {
	const normal = EDGE_NORMAL[side];
	const [axis, size] = normal.x === 0 ? (["y", "height"] as const) : (["x", "width"] as const);
	return (
		(center(route.target)[axis] - center(route.source)[axis]) * normal[axis] <
		-route.source[size] / 2
	);
}

export function sideAssignments(
	sides: readonly ConnectionEdge[],
	count: number,
): ConnectionEdge[][] {
	if (count === 0) return [[]];
	return sides.flatMap((side, index) =>
		sideAssignments([...sides.slice(0, index), ...sides.slice(index + 1)], count - 1).map(
			(rest) => [side, ...rest],
		),
	);
}

const BRANCH_SCREENS = 2;

const BRANCH_COMPLETIONS = 1;

function branchReach(route: RoutedEdge, side: ConnectionEdge): number {
	const out = pointAwayFromEdge(pointOnEdge(route.source, side), side, ROUTE_STUB_LENGTH);
	const end = center(route.target);
	return ROUTE_STUB_LENGTH + Math.abs(end.x - out.x) + Math.abs(end.y - out.y);
}

interface BranchSideSearch {
	readonly layoutGraph: GraphLayout;
	readonly renderOptions: GraphRenderOptions;
	readonly polish: RoutingPolish;
	readonly complete: (
		settled: SettledLayout,
		hopeless?: (layout: DiagramLayout) => boolean,
	) => CompletedLayout;
	readonly defectsOf: (layout: DiagramLayout) => readonly [number, number];
	readonly fewer: (a: readonly [number, number], b: readonly [number, number]) => boolean;
	readonly continuations: ReadonlySet<string>;
	base: SettledLayout;
	best: CompletedLayout;
	bestScore: number[];
}

type BranchCandidate = SettledLayout & { score: number[] };

export function chooseBranchSides(
	layoutGraph: GraphLayout,
	renderOptions: GraphRenderOptions,
	polish: RoutingPolish,
	arranged: SettledLayout,
	drawn: CompletedLayout,
	complete: (
		settled: SettledLayout,
		hopeless?: (layout: DiagramLayout) => boolean,
	) => CompletedLayout,
	defectsOf: (layout: DiagramLayout) => readonly [number, number],
	fewer: (a: readonly [number, number], b: readonly [number, number]) => boolean,
): CompletedLayout {
	const search: BranchSideSearch = {
		base: arranged,
		best: drawn,
		bestScore: branchScore(drawn.layout),
		complete,
		continuations: arranged.arrangement.wrap.continuations,
		defectsOf,
		fewer,
		layoutGraph,
		polish,
		renderOptions,
	};
	const decisions = new Set(
		drawn.layout.routedEdges
			.filter((route) => branches(route.source.kind))
			.map((route) => route.source.nodeId),
	);
	for (const decision of decisions) rebranch(search, decision);
	return search.best;
}

// A loop shows in the length it adds.
function branchScore(layout: DiagramLayout): number[] {
	return [
		arrowCrossings(layout.edgeArrows),
		detouredLines(layout.edgeArrows) + dippedArrivals(layout.edgeArrows).size,
		layout.edgeArrows.reduce((sum, arrow) => sum + routeLength(arrow.points), 0),
	];
}

function branchesNoWorse(
	search: BranchSideSearch,
	candidate: DiagramLayout,
	current: DiagramLayout,
): boolean {
	const { defectsOf, fewer } = search;
	const [labels, currentLabels] = [candidate, current].map(labelCrowding);
	return (
		!fewer(defectsOf(current), defectsOf(candidate)) &&
		routesNoWorse(candidate, current, false, true) &&
		headCrossers(candidate).size <= headCrossers(current).size &&
		hookedRoutes(candidate) <= hookedRoutes(current) &&
		labels!.every((count, index) => count <= currentLabels![index]!) &&
		readsNoWorse(candidate, current)
	);
}

function readsNoWorse(candidate: DiagramLayout, current: DiagramLayout): boolean {
	const [size, currentSize] = [candidate, current].map(drawnExtent);
	const [long, currentLong] = [size!, currentSize!].map(({ width, height }) =>
		Math.max(width, height),
	);
	return (
		long! <= currentLong! + AXIS_ALIGNED_EPSILON &&
		(long! < currentLong! - AXIS_ALIGNED_EPSILON ||
			exportAspect(size!.width, size!.height) <=
				exportAspect(currentSize!.width, currentSize!.height) + AXIS_ALIGNED_EPSILON)
	);
}

function rebranch(search: BranchSideSearch, decision: string): void {
	const { layoutGraph } = search;
	const feedback = layoutGraph.feedback;
	const { groups, routedEdges } = search.best.layout;
	const departures = routedEdges.filter(
		(route) => route.source.nodeId === decision && !isSelfLoop(route),
	);
	const own = departures.filter(
		(route) =>
			!feedback.has(route.edge.id) &&
			route.pinned === undefined &&
			route.pair === undefined &&
			!search.continuations.has(route.edge.id),
	);
	if (own.length < 2 || own.length > 3) return;
	const ids = new Set(own.map((route) => route.edge.id));
	const arrangedScore = branchScore(search.base.layout);
	const [loops, flawed] = [search.best.layout, search.base.layout]
		.map((layout) => {
			const lines = layout.edgeArrows.filter((arrow) => ids.has(arrow.edgeId));
			const count = layout.routedEdges.filter(
				(route) => ids.has(route.edge.id) && leavesAway(route, route.sourceEdge),
			).length;
			const flaw =
				count > 0 ||
				detouredLines(lines) > 0 ||
				dippedArrivals(lines).size > 0 ||
				arrowCrossings(lines) > 0;
			return [count, flaw] as const;
		})
		.reduce(([count, flaw], [next, nextFlaw]) => [Math.max(count, next), flaw || nextFlaw]);
	if (!flawed) return;
	const taken = new Set(
		departures.filter((route) => !ids.has(route.edge.id)).map((route) => route.sourceEdge),
	);
	const vertices = branchVertices(nodeFlow(layoutGraph.input, groups, decision)).filter(
		(side) => !taken.has(side),
	);
	const candidates = arrangedBranchCandidates(search, own, vertices, loops, arrangedScore);
	const chosen = completedBranchChoice(search, candidates);
	if (chosen)
		[search.base, search.best, search.bestScore] = [chosen.base, chosen.drawn, chosen.score];
}

function arrangedBranchCandidates(
	search: BranchSideSearch,
	own: readonly RoutedEdge[],
	vertices: readonly ConnectionEdge[],
	loops: number,
	arrangedScore: number[],
): BranchCandidate[] {
	const { base } = search;
	const looping = (order: readonly ConnectionEdge[]) =>
		own.filter((route, index) => leavesAway(route, order[index]!)).length;
	const reach = (order: readonly ConnectionEdge[]) =>
		own.reduce((sum, route, index) => sum + branchReach(route, order[index]!), 0);
	// Where a crossing repair moved the branches, the arranged layout's own
	// assignment is one of the others: it lays out as the arranged layout, and
	// completes to the drawn layout, so it is neither laid out nor completed again.
	const arrangedSides = own.map(
		(route) => base.layout.routedEdges.find((other) => other.edge.id === route.edge.id)?.sourceEdge,
	);
	return sideAssignments(vertices, own.length)
		.filter(
			(order) =>
				looping(order) <= loops && order.some((side, index) => side !== own[index]!.sourceEdge),
		)
		.sort((a, b) => reach(a) - reach(b))
		.slice(0, BRANCH_SCREENS)
		.map((order) => {
			if (order.every((side, index) => side === arrangedSides[index]))
				return { ...base, score: arrangedScore };
			const sides = new Map(base.arrangement.sides);
			own.forEach((route, index) =>
				sides.set(route.edge.id, { ...sides.get(route.edge.id), sourceEdge: order[index]! }),
			);
			const arrangement = { ...base.arrangement, sides };
			const layout = layoutDiagram(
				search.layoutGraph,
				search.renderOptions,
				search.polish,
				arrangement,
			);
			return { arrangement, defects: search.defectsOf(layout), layout, score: branchScore(layout) };
		})
		.filter((candidate) => !lowerScore(arrangedScore.slice(0, 2), candidate.score.slice(0, 2)))
		.sort((a, b) => (lowerScore(a.score, b.score) ? -1 : lowerScore(b.score, a.score) ? 1 : 0))
		.slice(0, BRANCH_COMPLETIONS);
}

function completedBranchChoice(
	search: BranchSideSearch,
	candidates: readonly BranchCandidate[],
): { base: SettledLayout; drawn: CompletedLayout; score: number[] } | undefined {
	let chosen: { base: SettledLayout; drawn: CompletedLayout; score: number[] } | undefined;
	for (const { score: _, ...settled } of candidates) {
		if (settled.layout === search.base.layout) continue;
		const candidate = search.complete(settled, (layout) =>
			lowerScore((chosen?.score ?? search.bestScore).slice(0, 2), branchScore(layout).slice(0, 2)),
		);
		const candidateScore = branchScore(candidate.layout);
		if (
			lowerScore(candidateScore, chosen?.score ?? search.bestScore) &&
			branchesNoWorse(search, candidate.layout, search.best.layout)
		)
			chosen = { base: settled, drawn: candidate, score: candidateScore };
	}
	return chosen;
}
