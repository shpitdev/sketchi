import { AXIS_ALIGNED_EPSILON } from "@sketchi/drawing";
import { type DiagramLayout } from "../layout-types";
import {
	routesNoWorse,
	detouredLines,
	headCrossers,
	touchingEdges,
	touchingLineCount,
} from "../layout-defects";
import { layoutDiagram } from "../layout-attempt";
import { laned } from "../lane-positions";
import {
	nearOutlines,
	hookedRoutes,
	lowerScore,
	labelCrowding,
	drawnLongSide,
	drawnAspect,
	sharedSegmentCount,
	dippedArrivals,
	labelsNoWorse,
} from "../route-polish/polish-scores";
import { routeAllEdges, TOUCH_MOVES, TOUCH_DRAWINGS } from "../route-search";
import {
	type LayoutSearch,
	defectsOf,
	fewer,
	routed,
	finished,
	polished,
	clearedLast,
	repaired,
} from "./layout-search";

// A line through another line's arrowhead reads as pointing into that head's
// target. Where one is left, the lines through a head are routed again after
// all the others, clear of heads first, and, in a graph few enough edges to
// repair, every line is. Of these, the clearest is kept that draws fewer
// lines through a head, no more export defects, crossings, reader findings,
// detours or crowded labels, and no longer a drawing: a narrower one may read
// past 2.45:1, but a longer one would shrink all its text.
export function clearHeads(search: LayoutSearch, kept: DiagramLayout): DiagramLayout {
	const { renderOptions, levels, orthogonal, repairable } = search;
	const crossers = orthogonal ? headCrossers(kept) : new Set<string>();
	const clearings: DiagramLayout[] = [];
	if (crossers.size > 0 && kept.portOffsets && kept.routeOptions) {
		const { edgeArrows, nodeShapes, portOffsets, routeOptions, routedEdges } = kept;
		const order = routedEdges.map((_, index) => index);
		const last = (index: number) => (crossers.has(routedEdges[index]!.edge.id) ? 1 : 0);
		clearings.push(
			finished(search, {
				...kept,
				edgeArrows: routeAllEdges(
					routedEdges,
					"orthogonal",
					portOffsets,
					nodeShapes,
					{ ...routeOptions, clearHeads: true },
					order.sort((a, b) => last(a) - last(b)),
					new Map(
						edgeArrows.filter((arrow) => !crossers.has(arrow.edgeId)).map((a) => [a.edgeId, a]),
					),
				),
			}),
		);
	}
	if (repairable && crossers.size > 0) {
		const arrangement = { ...search.best.arrangement, clearHeads: true };
		const attempt = layoutDiagram(search.layoutGraph, renderOptions, levels[0]!, arrangement);
		clearings.push(
			finished(
				search,
				repaired(search, { arrangement, defects: defectsOf(attempt), layout: attempt }).layout,
			),
		);
	}
	let layout = kept;
	for (const candidate of clearings.filter((candidate) => clearerOfHeads(candidate, kept)))
		if (layout === kept || lowerScore(headClearness(candidate), headClearness(layout)))
			layout = candidate;
	return layout;
}

const clearerOfHeads = (candidate: DiagramLayout, layout: DiagramLayout) => {
	const [defects, current] = [candidate, layout].map(defectsOf);
	const [labels, currentLabels] = [candidate, layout].map(labelCrowding);
	return (
		!fewer(current!, defects!) &&
		headCrossers(candidate).size < headCrossers(layout).size &&
		routesNoWorse(candidate, layout, false, true, true) &&
		drawnLongSide(candidate) <= drawnLongSide(layout) + AXIS_ALIGNED_EPSILON &&
		detouredLines(candidate.edgeArrows) <= detouredLines(layout.edgeArrows) &&
		labels!.every((count, index) => count <= currentLabels![index]!)
	);
};
const headClearness = (candidate: DiagramLayout) => [
	headCrossers(candidate).size,
	...routed(candidate, true),
];

// Two lines that meet anywhere but a clean crossing, one bending or ending on
// or beside the other (touchingLines), read as one line that forks or merges
// there: a reader can follow either into the other's target. Where the drawn
// layout leaves such pairs among at most TOUCH_MOVES lines, those lines are
// routed again after all the others, bending clear of other lines first:
// together in either order, and each alone. In a graph few enough edges to
// repair and not laned, every line is laid out again from scratch too, each
// gap between neighbors whose facing sides both carry a line spread to a
// lane each (Arrangement.spreadFacing). Of each kind, the candidates that,
// finished, touch fewer and fail no more are drawn in full, clearest first,
// up to TOUCH_DRAWINGS, and the first is kept that, as drawn, touches fewer
// and draws no more export defects, crossings, reader findings (a touching
// pair counts as one), lines through a head, hooks, shared segments, lines
// near nodes, dips, detours, crowded or detached labels, and no longer a
// drawing; the clearer of the two kinds wins.
export function clearTouches(
	search: LayoutSearch,
	layout: DiagramLayout,
	scratch: boolean,
): DiagramLayout {
	const diagram = search.layoutGraph.input;
	const { renderOptions, levels, arranged, orthogonal, repairable } = search;
	const touching = arranged && orthogonal ? touchingEdges(layout) : new Set<string>();
	if (touching.size === 0 || !layout.portOffsets || !layout.routeOptions) return layout;
	const { edgeArrows, nodeShapes, portOffsets, routeOptions, routedEdges } = layout;
	const order = routedEdges.map((_, index) => index);
	const moved = order.filter((index) => touching.has(routedEdges[index]!.edge.id));
	if (moved.length > TOUCH_MOVES) return layout;
	const touches = touchingLineCount(layout);
	const again = clearestOfTouches(
		search,
		layout,
		touches,
		[moved, [...moved].reverse(), ...moved.map((index) => [index])].map((last) => {
			const rerouted = new Set(last);
			return {
				...layout,
				edgeArrows: routeAllEdges(
					routedEdges,
					"orthogonal",
					portOffsets,
					nodeShapes,
					{ ...routeOptions, clearTouches: true },
					[...order.filter((index) => !rerouted.has(index)), ...last],
					new Map(
						edgeArrows
							.filter((_, index) => !rerouted.has(index))
							.map((arrow) => [arrow.edgeId, arrow]),
					),
				),
			};
		}),
	);
	// Lanes place their steps by lane, not by the gaps between neighbors.
	const arrangement = { ...search.best.arrangement, clearTouches: true, spreadFacing: true };
	const attempt =
		repairable && scratch && !laned(diagram)
			? layoutDiagram(search.layoutGraph, renderOptions, levels[0]!, arrangement)
			: undefined;
	const fresh = attempt
		? clearestOfTouches(search, layout, touches, [
				repaired(search, { arrangement, defects: defectsOf(attempt), layout: attempt }).layout,
			])
		: undefined;
	return fresh && (!again || lowerScore(touchClearness(fresh), touchClearness(again)))
		? fresh
		: (again ?? layout);
}

// Only a candidate that, finished, touches fewer and fails no more is
// worth polishing and clearing at last to be judged as drawn.
function clearestOfTouches(
	search: LayoutSearch,
	layout: DiagramLayout,
	touches: number,
	candidates: readonly DiagramLayout[],
): DiagramLayout | undefined {
	const screened = candidates
		.map((candidate) => finished(search, candidate))
		.filter(
			(candidate) =>
				touchingLineCount(candidate) < touches && !fewer(defectsOf(layout), defectsOf(candidate)),
		)
		.map((candidate) => ({ candidate, score: touchClearness(candidate) }))
		.sort((a, b) => (lowerScore(a.score, b.score) ? -1 : lowerScore(b.score, a.score) ? 1 : 0));
	for (const { candidate } of screened.slice(0, TOUCH_DRAWINGS)) {
		// Polished as drawn but for nesting, which tries every order of
		// every merge: most of the whole layout's polish.
		const drawn = clearedLast(search, polished(search, candidate, false));
		if (clearerOfTouches(drawn, layout, touches)) return drawn;
	}
	return undefined;
}

const clearerOfTouches = (candidate: DiagramLayout, layout: DiagramLayout, touches: number) =>
	!fewer(defectsOf(layout), defectsOf(candidate)) &&
	touchingLineCount(candidate) < touches &&
	routesNoWorse(candidate, layout, false, true, false, true, true) &&
	headCrossers(candidate).size <= headCrossers(layout).size &&
	hookedRoutes(candidate) <= hookedRoutes(layout) &&
	sharedSegmentCount(candidate) <= sharedSegmentCount(layout) &&
	nearOutlines(candidate) <= nearOutlines(layout) &&
	dippedArrivals(candidate.edgeArrows).size <= dippedArrivals(layout.edgeArrows).size &&
	drawnLongSide(candidate) <= drawnLongSide(layout) + AXIS_ALIGNED_EPSILON &&
	drawnAspect(candidate) <= drawnAspect(layout) + AXIS_ALIGNED_EPSILON &&
	detouredLines(candidate.edgeArrows) <= detouredLines(layout.edgeArrows) &&
	labelsNoWorse(candidate, layout);
const touchClearness = (candidate: DiagramLayout) => [
	touchingLineCount(candidate),
	...routed(candidate, true),
];
