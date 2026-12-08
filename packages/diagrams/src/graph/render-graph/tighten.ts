import { AXIS_ALIGNED_EPSILON } from "@sketchi/drawing";
import { type DiagramLayout, type Arrangement, type CompletedLayout } from "../layout-types";
import { routesNoWorse, detouredLines, headCrossers } from "../layout-defects";
import {
	layoutDiagram,
	portJogCount,
	compactGaps,
	laneBreadthFor,
	narrowStepGaps,
} from "../layout-attempt";
import { COMPACT_ASPECT } from "../node-positions/rank-layout";
import { FITTED_LONG_SIDE, WRAP_MIN_COLUMN_TEXT } from "../node-positions/wrap-plans";
import { laned, laneColumns } from "../lane-positions";
import { routeLength } from "../route-geometry";
import { EXPORT_PADDING, NODE_LABEL_FONT_SIZE } from "../measure";
import {
	nearOutlines,
	hookedRoutes,
	labelCrowding,
	dippedArrivals,
} from "../route-polish/polish-scores";
import {
	type LayoutSearch,
	defectsOf,
	fewer,
	lengthOf,
	finished,
	polished,
	clearedLast,
	repaired,
} from "./layout-search";

// A plain column, or a laned flow, still too long for its breadth, which no
// wrap shortened, tightens along the flow; so do the bands of a wrapped
// flow whose text a screen still shrinks below WRAP_MIN_COLUMN_TEXT. In
// lanes, a handoff to a lane
// further than the next first stays in its source's column where the lanes
// between are empty there (laneColumns). Then rank or column gaps draw as
// short as the lines in them allow (compactGaps), or, failing that, only
// those lines cross straight. Each is kept when it reads shorter (a wrapped
// flow: its long side shrinks, which tighter bands can reach by rerouting a
// line that ran out around them), routes no worse, lengthens, hooks or
// detours no line and crowds no label more. Lanes
// tighten only while no line runs through an arrowhead, before or after: the
// head repair below reroutes such a line, and closed-up lanes leave it less
// room to.
export function tightenFlow(search: LayoutSearch, finishedLayout: DiagramLayout): DiagramLayout {
	const diagram = search.layoutGraph.input;
	let layout = finishedLayout;
	if (laned(diagram) && tightenable(search, layout)) {
		const through = laneColumns(search.layoutGraph, true);
		if ([...laneColumns(search.layoutGraph)].some(([id, column]) => through.get(id) !== column))
			layout =
				tightened(search, layout, { ...search.best.arrangement, throughHandoffs: true }) ?? layout;
	}
	for (const straight of tightenable(search, layout) ? [false, true] : []) {
		const gaps = compactGaps(search.layoutGraph, layout, search.best.arrangement, straight);
		const candidate =
			gaps.size > 0
				? tightened(search, layout, { ...search.best.arrangement, compactGaps: gaps })
				: undefined;
		if (candidate) {
			layout = candidate;
			break;
		}
	}
	return layout;
}

const wrapped = (search: LayoutSearch) => search.best.arrangement.wrap.continuations.size > 0;
const longSide = (search: LayoutSearch, drawn: DiagramLayout) => {
	const { width, height } = lengthOf(search, drawn).size;
	return Math.max(width, height);
};

function tightenable(search: LayoutSearch, layout: DiagramLayout): boolean {
	const diagram = search.layoutGraph.input;
	const { arranged, orthogonal, vertical } = search;
	return (
		arranged &&
		orthogonal &&
		(laned(diagram) || (vertical && !search.layoutGraph.groups)) &&
		(wrapped(search)
			? !laned(diagram) &&
				(NODE_LABEL_FONT_SIZE * FITTED_LONG_SIDE) /
					(longSide(search, layout) + 2 * EXPORT_PADDING) <
					WRAP_MIN_COLUMN_TEXT
			: lengthOf(search, layout).aspect >= COMPACT_ASPECT) &&
		(!laned(diagram) || headCrossers(layout).size === 0)
	);
}

function tightened(
	search: LayoutSearch,
	layout: DiagramLayout,
	arrangement: Arrangement,
): DiagramLayout | undefined {
	const diagram = search.layoutGraph.input;
	const { renderOptions, levels } = search;
	const attempt = layoutDiagram(search.layoutGraph, renderOptions, levels[0]!, arrangement);
	const compact = repaired(search, { arrangement, defects: defectsOf(attempt), layout: attempt });
	const candidate = finished(search, compact.layout);
	const lengths = new Map(layout.edgeArrows.map((arrow) => [arrow.id, routeLength(arrow.points)]));
	if (
		!fewer(search.best.defects, compact.defects) &&
		routesNoWorse(candidate, layout, false, true) &&
		candidate.edgeArrows.every(
			(arrow) => routeLength(arrow.points) <= lengths.get(arrow.id)! + AXIS_ALIGNED_EPSILON,
		) &&
		(!laned(diagram) || headCrossers(candidate).size === 0) &&
		hookedRoutes(candidate) <= hookedRoutes(layout) &&
		detouredLines(candidate.edgeArrows) <= detouredLines(layout.edgeArrows) &&
		labelCrowding(candidate).every((count, index) => count <= labelCrowding(layout)[index]!) &&
		(wrapped(search)
			? longSide(search, candidate) < longSide(search, layout) - AXIS_ALIGNED_EPSILON
			: lengthOf(search, candidate).aspect < lengthOf(search, layout).aspect)
	) {
		search.best = compact;
		return candidate;
	}
	return undefined;
}

// A row of lanes still longer than LANE_ASPECT for its breadth raises its
// thinnest lanes to one breadth (laneBreadthFor), its steps centered in
// them. Kept when it reads shorter, routes no worse and hooks, detours or
// crowds no more; its lines may lengthen across the broader lanes.
export function broadenLanes(search: LayoutSearch, layout: DiagramLayout): DiagramLayout {
	const diagram = search.layoutGraph.input;
	const { renderOptions, levels, arranged, orthogonal } = search;
	const breadth =
		arranged &&
		orthogonal &&
		laned(diagram) &&
		search.best.arrangement.wrap.continuations.size === 0 &&
		headCrossers(layout).size === 0
			? laneBreadthFor(layout, lengthOf(search, layout).size)
			: undefined;
	if (breadth === undefined) return layout;
	const arrangement = { ...search.best.arrangement, laneBreadth: breadth };
	const attempt = layoutDiagram(search.layoutGraph, renderOptions, levels[0]!, arrangement);
	const broad = repaired(search, { arrangement, defects: defectsOf(attempt), layout: attempt });
	const candidate = finished(search, broad.layout);
	if (
		!fewer(search.best.defects, broad.defects) &&
		routesNoWorse(candidate, layout, false, true) &&
		headCrossers(candidate).size === 0 &&
		hookedRoutes(candidate) <= hookedRoutes(layout) &&
		detouredLines(candidate.edgeArrows) <= detouredLines(layout.edgeArrows) &&
		labelCrowding(candidate).every((count, index) => count <= labelCrowding(layout)[index]!) &&
		lengthOf(search, candidate).aspect < lengthOf(search, layout).aspect
	) {
		search.best = broad;
		return candidate;
	}
	return layout;
}

// A plain flow, untightened and unwrapped, whose polished line still steps
// sideways across a rank gap too narrow for the step to clear both its ends
// grows that gap (narrowStepGaps), so the step can sit midway: a step within
// a jog's reach of an arrowhead or a port reads as jogging into it. The
// grown layout keeps the drawn one's sides, its crossing repairs among them,
// and is finished and polished like it. Both are judged as they are drawn
// at last, after the last clearance: the grown one is kept when it stays
// short of tightening (COMPACT_ASPECT), draws fewer port jogs and no more
// export defects, crossings, reader findings, lines through a head, hooks,
// detours, dips or crowded labels, and passes no nearer a node. It draws
// longer only by the gaps it grows.
export function widenNarrowSteps(search: LayoutSearch, drawn: CompletedLayout): CompletedLayout {
	const diagram = search.layoutGraph.input;
	const { renderOptions, levels, arranged, orthogonal } = search;
	const narrow =
		arranged &&
		orthogonal &&
		!search.layoutGraph.groups &&
		!laned(diagram) &&
		drawn.settled.arrangement.wrap.continuations.size === 0 &&
		!drawn.settled.arrangement.compactGaps
			? narrowStepGaps(diagram, drawn.layout)
			: new Map<number, number>();
	if (narrow.size === 0)
		return { layout: clearedLast(search, drawn.layout), settled: drawn.settled };
	const arrangement = { ...drawn.settled.arrangement, widenGaps: narrow };
	const attempt = layoutDiagram(search.layoutGraph, renderOptions, levels[0]!, arrangement);
	const settled = { arrangement, defects: defectsOf(attempt), layout: attempt };
	const [candidate, current] = [polished(search, finished(search, attempt)), drawn.layout].map(
		(layout) => clearedLast(search, layout),
	);
	const [labels, currentLabels] = [candidate!, current!].map(labelCrowding);
	const grows =
		!fewer(defectsOf(current!), defectsOf(candidate!)) &&
		lengthOf(search, candidate!).aspect < COMPACT_ASPECT &&
		portJogCount(candidate!) < portJogCount(current!) &&
		routesNoWorse(candidate!, current!, false, true) &&
		headCrossers(candidate!).size <= headCrossers(current!).size &&
		hookedRoutes(candidate!) <= hookedRoutes(current!) &&
		detouredLines(candidate!.edgeArrows) <= detouredLines(current!.edgeArrows) &&
		dippedArrivals(candidate!.edgeArrows).size <= dippedArrivals(current!.edgeArrows).size &&
		labels!.every((count, index) => count <= currentLabels![index]!) &&
		nearOutlines(candidate!) <= nearOutlines(current!);
	return grows ? { layout: candidate!, settled } : { layout: current!, settled: drawn.settled };
}
