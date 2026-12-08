import { AXIS_ALIGNED_EPSILON } from "@sketchi/drawing";
import {
	type DiagramLayout,
	type Arrangement,
	type SettledLayout,
	type SideOverrides,
} from "../layout-types";
import { arrowCrossings, headCrossers, detouredLines, touchingLineCount } from "../layout-defects";
import { portOffsetsAt } from "../layout-attempt";
import { skipsRanks } from "../node-positions/rank-layout";
import { FITTED_LONG_SIDE, WRAP_EXTREME_ASPECT } from "../node-positions/wrap-plans";
import { laned } from "../lane-positions";
import {
	hookedRoutes,
	labelCrowding,
	drawnLongSide,
	drawnAspect,
	sharedSegmentCount,
	dippedArrivals,
} from "../route-polish/polish-scores";
import { OPPOSITE_EDGE, FORWARD_SIDE } from "../port-geometry";
import { withThroughRanks, withSiftedRanks } from "../topology";
import { unavoidableCrossings } from "../crossing-counts";
import { type LayoutSearch, defectsOf, fewer, routed } from "./layout-search";

const LONGER_FOR_CROSSINGS = 1.15;

const LABEL_ROOM_FOR_CROSSING = 8;

export function drawnRivals(
	search: LayoutSearch,
	beforeRepairs: SettledLayout,
	layout: DiagramLayout,
): Partial<Arrangement>[] {
	const diagram = search.layoutGraph.input;
	const rivalled =
		search.repairable &&
		!laned(diagram) &&
		beforeRepairs.arrangement.wrap.continuations.size === 0 &&
		arrowCrossings(layout.edgeArrows) >
			unavoidableCrossings(diagram.edges.map((edge) => [edge.source, edge.target]));
	try {
		return rivalled ? rivals(search, beforeRepairs, layout) : [];
	} catch {
		return [];
	}
}

function rivals(
	search: LayoutSearch,
	beforeRepairs: SettledLayout,
	layout: DiagramLayout,
): Partial<Arrangement>[] {
	search.layoutGraph = search.layoutGraph.groups
		? withThroughRanks(search.layoutGraph, beforeRepairs.arrangement.reorder)
		: withSiftedRanks(search.layoutGraph);
	const through = search.layoutGraph.groups?.top.through;
	return [
		...(nests(search, layout) ? [{ nestAround: true }] : []),
		...(skipsRanks(search.layoutGraph, arrowCrossings(layout.edgeArrows))
			? [{ skipLanes: true }]
			: []),
		...(through !== undefined
			? [
					{
						throughBlocks: true,
						sides: new Map([
							...(beforeRepairs.arrangement.sides ?? []),
							...backInto(search, through.entries),
						]),
					},
				]
			: []),
	];
}

function nests(search: LayoutSearch, layout: DiagramLayout): boolean {
	const { portOffsets, routedEdges } = layout;
	if (!portOffsets) return false;
	const nested = portOffsetsAt(
		routedEdges,
		search.levels[0]!,
		"nested",
		laned(search.layoutGraph.input),
	);
	return [...nested].some(([key, offset]) => portOffsets.get(key) !== offset);
}

function backInto(search: LayoutSearch, entries: ReadonlySet<string>): SideOverrides {
	const { direction } = search.layoutGraph.input.layout;
	return new Map(
		[...entries]
			.filter((id) => search.layoutGraph.feedback.has(id))
			.map((id) => [
				id,
				{ sourceEdge: OPPOSITE_EDGE[FORWARD_SIDE[direction]], targetEdge: FORWARD_SIDE[direction] },
			]),
	);
}

export function straighter(candidate: DiagramLayout, current: DiagramLayout): boolean {
	const [crossings, findings] = routed(candidate, true) as [number, number];
	const [currentCrossings, currentFindings] = routed(current, true) as [number, number];
	const [labels, labelRoom] = labelCrowding(candidate);
	const [currentLabels, currentRoom] = labelCrowding(current);
	const aspect = drawnAspect(candidate);
	return (
		crossings < currentCrossings &&
		arrowCrossings(candidate.edgeArrows, false) <= arrowCrossings(current.edgeArrows, false) &&
		crossings + findings <= currentCrossings + currentFindings &&
		touchingLineCount(candidate) <= touchingLineCount(current) &&
		!fewer(defectsOf(current), defectsOf(candidate)) &&
		(aspect < WRAP_EXTREME_ASPECT || aspect <= drawnAspect(current) + AXIS_ALIGNED_EPSILON) &&
		headCrossers(candidate).size <= headCrossers(current).size &&
		hookedRoutes(candidate) <= hookedRoutes(current) &&
		detouredLines(candidate.edgeArrows) <= detouredLines(current.edgeArrows) &&
		dippedArrivals(candidate.edgeArrows).size <= dippedArrivals(current.edgeArrows).size &&
		labels <= currentLabels &&
		labelRoom <= currentRoom + (currentCrossings - crossings) * LABEL_ROOM_FOR_CROSSING &&
		drawnLongSide(candidate) <=
			Math.max(drawnLongSide(current) * LONGER_FOR_CROSSINGS, FITTED_LONG_SIDE) &&
		sharedSegmentCount(candidate) <= sharedSegmentCount(current)
	);
}
