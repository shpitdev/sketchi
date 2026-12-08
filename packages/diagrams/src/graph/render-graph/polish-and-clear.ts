import {
	type DiagramLayout,
	type Arrangement,
	type SettledLayout,
	type CompletedLayout,
} from "../layout-types";
import { arrowCrossings } from "../layout-defects";
import { layoutDiagram } from "../layout-attempt";
import { laned } from "../lane-positions";
import { chooseBranchSides } from "../route-polish/branch-sides";
import { repairCrossings, CROSSING_REPAIR_MAX_CROSSINGS } from "../route-polish/crossing-repair";
import { TOUCH_ROUNDS } from "../route-search";
import {
	type LayoutSearch,
	defectsOf,
	fewer,
	cleaner,
	consider,
	finished,
	polished,
	repaired,
} from "./layout-search";
import { tightenFlow, broadenLanes, widenNarrowSteps } from "./tighten";
import { clearHeads, clearTouches } from "./clear-heads-and-touches";
import { drawnRivals, straighter } from "./rivals";

const RIVAL_CROSSING_SLACK = 2;

export function polishAndClear(search: LayoutSearch): DiagramLayout {
	const diagram = search.layoutGraph.input;
	const { renderOptions, levels, arranged, orthogonal, repairable } = search;

	if (arranged && orthogonal && laned(diagram))
		consider(search, { ...search.best.arrangement, separateRoles: true }, false);
	const beforeRepairs = search.best;
	let drawn = complete(search, beforeRepairs);
	search.best = drawn.settled;
	if (repairable && !laned(diagram)) {
		drawn = chooseBranchSides(
			search.layoutGraph,
			renderOptions,
			levels[0]!,
			beforeRepairs,
			drawn,
			(unrepaired, hopeless) => complete(search, unrepaired, hopeless),
			defectsOf,
			fewer,
		);
		search.best = drawn.settled;
	}
	drawn = drawnToTheEnd(search, drawn);
	search.best = drawn.settled;
	for (const rivalArrangement of drawnRivals(search, beforeRepairs, drawn.layout)) {
		if (arrowCrossings(drawn.layout.edgeArrows) === 0) break;
		try {
			drawn = rivalFrom(search, beforeRepairs, drawn, rivalArrangement);
		} catch {
			// A rival that fails to lay out leaves the drawing as it was.
		}
		search.best = drawn.settled;
	}
	return drawn.layout;
}

function complete(
	search: LayoutSearch,
	unrepaired: SettledLayout,
	hopeless?: (layout: DiagramLayout) => boolean,
): CompletedLayout {
	search.best = repaired(search, unrepaired);
	repairAroundBands(search, unrepaired);
	unpairCrossingReturns(search);
	let layout = finished(search, search.best.layout);
	// A rival already beaten as repaired needs no tightening or head repair.
	if (hopeless?.(layout)) return { layout, settled: search.best };
	layout = tightenFlow(search, layout);
	layout = broadenLanes(search, layout);
	layout = clearHeads(search, layout);
	return { layout, settled: search.best };
}

// Continuations through the gap between bands that still cross after the
// repairs give way to continuations around the ends of the bands, repaired
// the same way, where those route no worse and end with strictly fewer
// crossings or reader findings.
function repairAroundBands(search: LayoutSearch, unrepaired: SettledLayout): void {
	const diagram = search.layoutGraph.input;
	const { renderOptions, levels, repairable } = search;
	const { wrap: gapWrap } = unrepaired.arrangement;
	if (
		repairable &&
		!laned(diagram) &&
		gapWrap.continuations.size > 0 &&
		!gapWrap.lineBreaks &&
		arrowCrossings(search.best.layout.edgeArrows) > 0
	) {
		const arrangement = { ...unrepaired.arrangement, wrap: { ...gapWrap, lineBreaks: true } };
		const layout = layoutDiagram(search.layoutGraph, renderOptions, levels[0]!, arrangement);
		const around = repaired(search, { arrangement, defects: defectsOf(layout), layout });
		if (
			!fewer(search.best.defects, around.defects) &&
			cleaner(around.layout, search.best.layout, true)
		)
			search.best = around;
	}
}

// Only pairs still crossing after the normal repairs may leave their lanes.
// One extra ordinary-routing layout is screened by the same export/reader
// admission as other candidates. Preserve every unrelated paired lane.
function unpairCrossingReturns(search: LayoutSearch): void {
	const { renderOptions, levels, repairable } = search;
	if (!renderOptions.pairedReturns || arrowCrossings(search.best.layout.edgeArrows) === 0) return;
	const previous = search.best;
	const arrows = new Map(search.best.layout.edgeArrows.map((arrow) => [arrow.edgeId, arrow]));
	const unpairedReturns = new Set<string>();
	for (const route of search.best.layout.routedEdges) {
		const arrow = arrows.get(route.edge.id);
		if (
			route.pair === undefined ||
			!arrow ||
			!search.best.layout.edgeArrows.some(
				(other) => other !== arrow && arrowCrossings([arrow, other]) > 0,
			)
		)
			continue;
		for (const member of search.best.layout.routedEdges)
			if (
				member.pair !== undefined &&
				(member.edge.id === route.edge.id ||
					(member.edge.source === route.edge.target && member.edge.target === route.edge.source))
			)
				unpairedReturns.add(member.edge.id);
	}
	if (unpairedReturns.size === 0) return;
	consider(search, { ...search.best.arrangement, unpairedReturns }, true);
	const remaining = arrowCrossings(search.best.layout.edgeArrows);
	if (
		search.best !== previous &&
		repairable &&
		remaining > 0 &&
		remaining <= CROSSING_REPAIR_MAX_CROSSINGS
	)
		search.best = repairCrossings(
			search.layoutGraph,
			renderOptions,
			levels[0]!,
			search.best,
			defectsOf,
			fewer,
		);
	const keptPairs = new Set(
		search.best.layout.routedEdges
			.filter((route) => route.pair !== undefined)
			.map((route) => route.edge.id),
	);
	if (
		previous.layout.routedEdges.some(
			(route) =>
				route.pair !== undefined &&
				!unpairedReturns.has(route.edge.id) &&
				!keptPairs.has(route.edge.id),
		)
	)
		search.best = previous;
}

function drawnToTheEnd(search: LayoutSearch, start: CompletedLayout): CompletedLayout {
	search.best = start.settled;
	const widened = widenNarrowSteps(search, {
		layout: polished(search, start.layout),
		settled: start.settled,
	});
	search.best = widened.settled;
	let layout = widened.layout;
	for (let round = 0; round < TOUCH_ROUNDS; round += 1) {
		const cleared = clearTouches(search, layout, round === 0);
		if (cleared === layout) break;
		layout = cleared;
	}
	return { layout, settled: search.best };
}

// A rival only ever improves the drawing: one that fails to lay out leaves
// the drawing as it was.
function rivalFrom(
	search: LayoutSearch,
	beforeRepairs: SettledLayout,
	drawn: CompletedLayout,
	rivalArrangement: Partial<Arrangement>,
): CompletedLayout {
	const { renderOptions, levels } = search;
	const arrangement = { ...beforeRepairs.arrangement, ...rivalArrangement };
	const attempt = layoutDiagram(search.layoutGraph, renderOptions, levels[0]!, arrangement);
	const crossings = arrowCrossings(drawn.layout.edgeArrows);
	// A rival that crosses far more before its repairs than the arranged
	// layout did, or still crosses as many once repaired, is drawn no further.
	if (
		arrowCrossings(attempt.edgeArrows) >
		arrowCrossings(beforeRepairs.layout.edgeArrows) + RIVAL_CROSSING_SLACK
	)
		return drawn;
	// Completing and drawing the rival draws over the layout in hand.
	const completed = complete(
		search,
		{ arrangement, defects: defectsOf(attempt), layout: attempt },
		(candidate) => arrowCrossings(candidate.edgeArrows) >= crossings,
	);
	if (arrowCrossings(completed.layout.edgeArrows) >= crossings) return drawn;
	const rival = drawnToTheEnd(search, completed);
	return straighter(rival.layout, drawn.layout) ? rival : drawn;
}
