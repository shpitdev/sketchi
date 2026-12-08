import { type GraphInput } from "../graph-input";
import { type GraphRenderOptions } from "../graph-options";
import { type DiagramLayout, type Arrangement, type SettledLayout } from "../layout-types";
import {
	exportRouteDefects,
	inwardEndpoints,
	arrowCrossings,
	readerFindingCount,
	routesNoWorse,
	WRAP_ASPECT,
} from "../layout-defects";
import { polishLevels, layoutDiagram, portJogCount } from "../layout-attempt";
import {
	FITTED_LONG_SIDE,
	WRAP_EXTREME_ASPECT,
	WRAP_MIN_COLUMN_TEXT,
	WRAP_COLUMN_BALANCE,
	WRAP_MIN_LENGTH,
} from "../node-positions/wrap-plans";
import { PLAIN_ARRANGEMENT } from "../plain-arrangement";
import { groupBlocks, laneBlocks } from "../containers";
import { drawnSize } from "../route-geometry";
import { placedBranchLabels, clearLabels, clearOutlines } from "../branch-labels";
import { EXPORT_PADDING, NODE_LABEL_FONT_SIZE } from "../measure";
import { stepsClearOfEnds } from "../route-polish/step-moves";
import {
	centerLoneArrivals,
	endsOffCorners,
	straightenArrivals,
	polishArrivals,
} from "../route-polish/arrival-polish";
import { returnsToNearVertices, nestSharedArrivals } from "../route-polish/shared-arrivals";
import { drawsNoWorse, nearOutlines } from "../route-polish/polish-scores";
import {
	repairCrossings,
	CROSSING_REPAIR_MAX_CROSSINGS,
	CROSSING_REPAIR_MAX_EDGES,
} from "../route-polish/crossing-repair";
import { type GraphLayout, prepareGraph } from "../topology";

export interface LayoutSearch {
	readonly renderOptions: GraphRenderOptions;
	readonly levels: ReturnType<typeof polishLevels>;
	readonly arranged: boolean;
	readonly orthogonal: boolean;
	readonly vertical: boolean;
	readonly repairable: boolean;
	layoutGraph: GraphLayout;
	best: SettledLayout;
}

// Export defects come first; inward endpoints only break ties.
export const defectsOf = (attempt: DiagramLayout) =>
	[
		exportRouteDefects(attempt.edgeArrows, attempt.nodeShapes, attempt.groups, attempt.lanes)
			.length,
		inwardEndpoints(attempt.edgeArrows, attempt.nodeShapes),
	] as const;
export const fewer = (a: readonly [number, number], b: readonly [number, number]) =>
	a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
// Another arrangement is tried at full polish only, and kept when it has no more
// defects and routes no worse (or, `fewerCrossings`, with strictly fewer crossings).
// Crossings, then reader findings, as the layout guards count them.
export const routed = (layout: DiagramLayout, runs: boolean) => [
	arrowCrossings(layout.edgeArrows, runs),
	readerFindingCount(layout.edgeArrows, [
		...layout.nodeShapes,
		...groupBlocks(layout.groups),
		...laneBlocks(layout.lanes),
	]),
];
export const cleaner = (layout: DiagramLayout, current: DiagramLayout, runs: boolean) => {
	const [counts, currentCounts] = [layout, current].map((candidate) => routed(candidate, runs));
	return (
		routesNoWorse(layout, current, false, runs) &&
		counts!.some((count, index) => count < currentCounts![index]!)
	);
};
// A flow too long to read pays for its length, which no crossing or finding
// outweighs one for one: a layout that brings it within a readable aspect
// also routes no worse when it draws no more flaws in all, its crossings
// and reader findings together, than the long one.
const flawCount = (layout: DiagramLayout) =>
	routed(layout, false).reduce((sum, count) => sum + count, 0);
const readsWhole = (search: LayoutSearch, layout: DiagramLayout, current: DiagramLayout) =>
	lengthOf(search, current).tooLong &&
	!lengthOf(search, layout).tooLong &&
	flawCount(layout) <= flawCount(current);
export const consider = (
	search: LayoutSearch,
	arrangement: Arrangement,
	fewerCrossings: boolean,
	cleanerOnly = false,
	readable = false,
) => {
	const { renderOptions, levels } = search;

	const layout = layoutDiagram(search.layoutGraph, renderOptions, levels[0]!, arrangement);
	const defects = defectsOf(layout);
	if (
		!fewer(search.best.defects, defects) &&
		(cleanerOnly
			? cleaner(layout, search.best.layout, false)
			: routesNoWorse(layout, search.best.layout, fewerCrossings, false) ||
				(readable && readsWhole(search, layout, search.best.layout)))
	)
		search.best = { arrangement, defects, layout };
	return layout;
};
export const lengthOf = (search: LayoutSearch, layout: DiagramLayout) => {
	const { vertical } = search;
	const size = drawnSize(
		[...layout.nodeShapes, ...groupBlocks(layout.groups), ...laneBlocks(layout.lanes)],
		layout.edgeArrows,
		placedBranchLabels(
			[...layout.edgeArrows],
			layout.routedEdges,
			layout.nodeShapes,
			layout.groups,
			false,
			layout.lanes,
		).bounds,
	);
	const [along, across] = vertical ? [size.height, size.width] : [size.width, size.height];
	const aspect = (along + 2 * EXPORT_PADDING) / (across + 2 * EXPORT_PADDING);
	const fittedText =
		(NODE_LABEL_FONT_SIZE * FITTED_LONG_SIDE) / (Math.max(along, across) + 2 * EXPORT_PADDING);
	return {
		aspect,
		balance:
			vertical && aspect < WRAP_EXTREME_ASPECT && fittedText >= WRAP_MIN_COLUMN_TEXT
				? WRAP_COLUMN_BALANCE
				: 0,
		size,
		tooLong:
			aspect >= WRAP_EXTREME_ASPECT ||
			(aspect >= WRAP_ASPECT && (vertical || along >= WRAP_MIN_LENGTH)),
	};
};
export const finished = (search: LayoutSearch, settled: DiagramLayout) =>
	search.orthogonal ? clearLabels(clearOutlines(settled)) : settled;
// Returns that wind round to a decision's far side, lines that turn over a
// corner into a crowded side, dip into their target, cross or wind round
// another line into one end, jog beside a port, meet a rounded node within
// its corner's curve, land alone by a side's corner or step sideways beside
// an end are polished where that draws no worse: last, after every choice.
// The ends' polish, from the straight runs on:
export const polished = (search: LayoutSearch, drawn: DiagramLayout, nest = true) => {
	const diagram = search.layoutGraph.input;
	const { renderOptions, orthogonal } = search;

	const finish = (layout: DiagramLayout) => finished(search, layout);
	const polishedEnds = (arrived: DiagramLayout) =>
		stepsClearOfEnds(
			renderOptions,
			diagram,
			centerLoneArrivals(
				renderOptions,
				diagram,
				endsOffCorners(
					renderOptions,
					diagram,
					straightenArrivals(arrived, finish, defectsOf, fewer),
					finish,
					defectsOf,
					fewer,
				),
				finish,
				defectsOf,
				fewer,
			),
			defectsOf,
			fewer,
		);

	if (!orthogonal) return drawn;
	const arrived = polishArrivals(
		search.layoutGraph,
		returnsToNearVertices(search.layoutGraph, renderOptions, drawn, finish, defectsOf, fewer),
		finish,
		defectsOf,
		fewer,
	);
	const plain = polishedEnds(arrived);
	if (!nest) return plain;
	// Lines merging into one end nest (nestSharedArrivals) where, polished
	// to the end, that draws no worse than leaving them: a nesting that
	// removes one crossing must not bar a later polish that removes more.
	const nested = nestSharedArrivals(
		search.layoutGraph,
		renderOptions,
		arrived,
		finish,
		defectsOf,
		fewer,
	);
	if (nested === arrived) return plain;
	const candidate = polishedEnds(nested);
	return drawsNoWorse(candidate, plain, defectsOf, fewer) &&
		nearOutlines(candidate) <= nearOutlines(plain) &&
		portJogCount(candidate) <= portJogCount(plain)
		? candidate
		: plain;
};
// A line the finished layout moved clear of one node it passed too closely,
// or by one run, moves clear of every other it still passes. Only last,
// after every choice: a crossing it removes on the way would otherwise bar
// the rivals that clear lines out of arrowheads.
export const clearedLast = (search: LayoutSearch, settled: DiagramLayout) => {
	const { orthogonal } = search;
	if (!orthogonal) return settled;
	const cleared = clearOutlines(settled, true);
	return cleared === settled ? settled : clearLabels(cleared);
};

export function settleWithPolishFallback(
	diagram: GraphInput,
	renderOptions: GraphRenderOptions,
): LayoutSearch {
	const layoutGraph = prepareGraph(diagram, renderOptions.placement === undefined);
	// Polish must never cost a valid export: drop passes until the export defects and
	// inward endpoints are as few as the plain router's, preferring more polish on a tie.
	const levels = polishLevels(diagram.layout.edgeRouting);
	const settle = (arrangement: Arrangement) => {
		const [first, ...fallbacks] = levels;
		let layout = layoutDiagram(layoutGraph, renderOptions, first!, arrangement);
		let defects = defectsOf(layout);
		for (const polish of fallbacks) {
			if (defects[0] === 0 && defects[1] === 0) break;
			const candidate = layoutDiagram(layoutGraph, renderOptions, polish, arrangement);
			const candidateDefects = defectsOf(candidate);
			if (fewer(candidateDefects, defects)) [layout, defects] = [candidate, candidateDefects];
		}
		return { arrangement, defects, layout };
	};
	const best = settle(PLAIN_ARRANGEMENT);
	const arranged = renderOptions.placement === undefined;

	const orthogonal = diagram.layout.edgeRouting === "orthogonal";
	const vertical = diagram.layout.direction === "TB" || diagram.layout.direction === "BT";
	const repairable = arranged && orthogonal && diagram.edges.length <= CROSSING_REPAIR_MAX_EDGES;
	return {
		renderOptions,
		layoutGraph,
		levels,
		best,
		arranged,
		orthogonal,
		vertical,
		repairable,
	};
}

export function repaired(search: LayoutSearch, settled: SettledLayout): SettledLayout {
	const { renderOptions, levels, repairable } = search;
	const crossings = arrowCrossings(settled.layout.edgeArrows);
	return repairable && crossings > 0 && crossings <= CROSSING_REPAIR_MAX_CROSSINGS
		? repairCrossings(search.layoutGraph, renderOptions, levels[0]!, settled, defectsOf, fewer)
		: settled;
}
