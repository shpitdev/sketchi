import { AXIS_ALIGNED_EPSILON } from "@sketchi/drawing";
import {
	type DiagramLayout,
	type Arrangement,
	type SettledLayout,
	type Wrap,
} from "../layout-types";
import {
	arrowCrossings,
	readerFindingCount,
	routesNoWorse,
	detouredLines,
	headCrossers,
} from "../layout-defects";
import {
	layoutDiagram,
	zoneCutEdges,
	behindRankStep,
	zonesWithoutAlongsideRoom,
	GROUP_SLACK,
} from "../layout-attempt";
import { ZONE_WRAP_ROUNDS, planZoneWraps } from "../node-positions/wrap-plans";
import { TOP_LEVEL } from "../node-positions/grouped-positions";
import { positionLayout } from "../node-positions/node-positions";
import { groupBlocks } from "../containers";
import { routeLength } from "../route-geometry";
import { ROUTE_STUB_LENGTH } from "../port-geometry";
import { hookedRoutes, lowerScore, nearOutlines } from "../route-polish/polish-scores";
import { repairCrossings } from "../route-polish/crossing-repair";
import { type GroupStructure } from "../topology";
import {
	type LayoutSearch,
	defectsOf,
	fewer,
	lengthOf,
	finished,
	polished,
	clearedLast,
} from "./layout-search";

type ScoredLayout = SettledLayout & { score: number[] };

type ZoneWrapPlan = { hangs: boolean; zoneWraps: ReadonlyMap<string, Wrap> };

export function wrapZones(search: LayoutSearch): void {
	const { arranged, orthogonal } = search;

	const structure = search.layoutGraph.groups;
	// A grouped flow still too long wraps level by level, each band reading in the
	// stated direction and each group a whole block of its level, since a band cut
	// would split a group (planZoneWraps). Of the plans that route no worse, the
	// first with no more crossings or reader findings than before is kept, else
	// the one with the fewest crossings, then findings, then the squarest; one
	// still too long plans again from the wrap it kept. A state machine's
	// composite states never wrap: with no direction stated, it reads in whichever
	// of two reads better instead (renderStateMachineDiagram).
	for (
		let round = 0;
		round < ZONE_WRAP_ROUNDS &&
		arranged &&
		orthogonal &&
		structure !== undefined &&
		(structure.zoned || structure.composites.size === 0);
		round += 1
	) {
		const length = lengthOf(search, search.best.layout);
		if (!length.tooLong) break;
		const chosen = chooseZonePlan(search, structure, length);
		if (!chosen) break;
		search.best = risenBands(search, structure, chosen);
	}
	routeAroundRanks(search);
	growRoomlessZones(search);
}

function zoneScore(search: LayoutSearch, layout: DiagramLayout): number[] {
	return [
		arrowCrossings(layout.edgeArrows, false),
		readerFindingCount(layout.edgeArrows, [...layout.nodeShapes, ...groupBlocks(layout.groups)]),
		lengthOf(search, layout).aspect,
	];
}

function findingsOf(drawn: DiagramLayout): number {
	return readerFindingCount(drawn.edgeArrows, [...drawn.nodeShapes, ...groupBlocks(drawn.groups)]);
}

// As drawn, each line cleared at last of every node it still passes: no more
// crossings, detours, hooks, lines through heads or lines near nodes than the
// reference, and no line past twice its direct connection beyond its stubs.
// Judging `findings`, also no more reader findings, port jogs included, as
// drawn or, where the drawing has more, as both are polished at last: the
// ends' polish removes jogs a line steps on the way.
function drawnNoWorse(
	search: LayoutSearch,
	candidate: DiagramLayout,
	reference: DiagramLayout,
	findings = false,
): boolean {
	const [drawnCandidate, drawnReference] = [candidate, reference].map((settled) =>
		clearedLast(search, finished(search, settled)),
	);
	return (
		[false, true].every(
			(runs) =>
				arrowCrossings(drawnCandidate!.edgeArrows, runs) <=
				arrowCrossings(drawnReference!.edgeArrows, runs),
		) &&
		detouredLines(drawnCandidate!.edgeArrows) <= detouredLines(drawnReference!.edgeArrows) &&
		hookedRoutes(drawnCandidate!) <= hookedRoutes(drawnReference!) &&
		headCrossers(drawnCandidate!).size <= headCrossers(drawnReference!).size &&
		nearOutlines(drawnCandidate!) <= nearOutlines(drawnReference!) &&
		drawnCandidate!.edgeArrows.every((arrow) => {
			const [start, end] = [arrow.points[0], arrow.points.at(-1)!];
			return (
				arrow.sourceNodeId === arrow.targetNodeId ||
				routeLength(arrow.points) <=
					2 * (Math.abs(end.x - start.x) + Math.abs(end.y - start.y)) + 2 * ROUTE_STUB_LENGTH
			);
		}) &&
		(!findings ||
			findingsOf(drawnCandidate!) <= findingsOf(drawnReference!) ||
			findingsOf(clearedLast(search, polished(search, finished(search, candidate)))) <=
				findingsOf(clearedLast(search, polished(search, finished(search, reference)))))
	);
}

function chooseZonePlan(
	search: LayoutSearch,
	structure: GroupStructure,
	length: ReturnType<typeof lengthOf>,
): ScoredLayout | undefined {
	const kept = search.best;
	let chosen: ScoredLayout | undefined;
	let repairedChoice: ScoredLayout | undefined;
	// A chosen plan whose cuts carry a line skipping ranks also gives way to a
	// later plan adding nothing that crosses fewer lines or draws fewer
	// findings: the skipping line may cross another, so the plan is kept only
	// where it draws neither more than such a rival.
	let yielding = false;
	for (const { hangs, zoneWraps } of zonePlans(search, structure, kept, length)) {
		const judged = judgedZonePlan(search, structure, kept, hangs, zoneWraps);
		if (!judged) continue;
		const { arrangement, defects, layout, repaired } = judged;
		const score = zoneScore(search, layout);
		// A plan with no more crossings or reader findings than before needs no
		// rival; a repaired one does among zones, where it is a fallback.
		const [crossings, findings] = zoneScore(search, kept.layout);
		const unrivaled = score[0]! <= crossings! && score[1]! <= findings!;
		if (repaired) {
			if (!repairedChoice || lowerScore(score, repairedChoice.score))
				repairedChoice = { arrangement, defects, layout, score };
			if (!structure.zoned && unrivaled) break;
			continue;
		}
		if (
			hangs &&
			(score[0]! >= crossings! || (chosen !== undefined && score[0]! >= chosen.score[0]!))
		)
			continue;
		const skips = [...zoneWraps.values()].some((wrap) => wrap.skips);
		if (
			!chosen ||
			lowerScore(score, chosen.score) ||
			(yielding && unrivaled && (score[0]! < chosen.score[0]! || score[1]! < chosen.score[1]!))
		) {
			chosen = { arrangement, defects, layout, score };
			yielding = skips;
		}
		if (unrivaled && !skips) break;
	}
	// A repaired plan only keeps sibling zones side by side: it replaces a
	// chosen plan that stacks them, or one still too long, which plans again
	// and may stack them, where it crosses and finds no more and is not too
	// long itself. Every plan for a row of frames wraps its top level, so there
	// it replaces any chosen plan it crosses and finds no more than.
	if (
		repairedChoice &&
		(!chosen ||
			((chosen.arrangement.zoneWraps?.has(TOP_LEVEL) ||
				(lengthOf(search, chosen.layout).tooLong &&
					!lengthOf(search, repairedChoice.layout).tooLong)) &&
				repairedChoice.score[0]! <= chosen.score[0]! &&
				repairedChoice.score[1]! <= chosen.score[1]!))
	)
		chosen = repairedChoice;
	return chosen;
}

// A row's plans keep its zones along the flow. Those that hang a zone come
// last, each kept only where it crosses fewer lines than the row and than
// any plan before it, as a dense graph's lines back against the flow may;
// a row that crosses none plans none.
function zonePlans(
	search: LayoutSearch,
	structure: GroupStructure,
	kept: SettledLayout,
	length: ReturnType<typeof lengthOf>,
): ZoneWrapPlan[] {
	const diagram = search.layoutGraph.input;
	const rowOfZones =
		structure.zoned &&
		(diagram.layout.direction === "LR" || diagram.layout.direction === "RL") &&
		arrowCrossings(kept.layout.edgeArrows, false) > 0;
	return [false, ...(rowOfZones ? [true] : [])].flatMap((hangs) =>
		planZoneWraps(
			search.layoutGraph,
			structure,
			kept.arrangement,
			length.balance,
			length.size,
			hangs,
		).map((zoneWraps) => ({ hangs, zoneWraps })),
	);
}

function judgedZonePlan(
	search: LayoutSearch,
	structure: GroupStructure,
	kept: SettledLayout,
	hangs: boolean,
	zoneWraps: ReadonlyMap<string, Wrap>,
): (SettledLayout & { repaired: boolean }) | undefined {
	const { renderOptions, levels, repairable } = search;
	const planned = {
		...kept.arrangement,
		crossingRepair: repairable || kept.arrangement.crossingRepair,
		zoneWraps,
	};
	const drawn = layoutDiagram(search.layoutGraph, renderOptions, levels[0]!, planned);
	// A plan that crosses more than the layout it replaces routes each line
	// across the fewest lines before it, so a crossing the plain router draws
	// does not alone push sibling zones apart. One still refused that keeps
	// the top level in one band, left a single crossing more, is judged as
	// the crossing repairs leave it, as the kept plan is drawn, where they
	// leave it crossing, detouring, hooking and passing near nodes no more
	// than the layout it replaces, and no line in it runs more than twice
	// its direct connection, past its stubs: a crossing a line's side change
	// removes does not stack zones either. Such a plan never stacks them
	// itself. A row or column of frames wraps its top level alone, so each of
	// its plans may be judged so.
	const crossed =
		!planned.avoidCrossings &&
		arrowCrossings(drawn.edgeArrows, false) > arrowCrossings(kept.layout.edgeArrows, false);
	const rerouted = crossed
		? layoutDiagram(search.layoutGraph, renderOptions, levels[0]!, {
				...planned,
				avoidCrossings: true,
			})
		: drawn;
	const unrepaired: SettledLayout = {
		arrangement: crossed ? { ...planned, avoidCrossings: true } : planned,
		defects: defectsOf(rerouted),
		layout: rerouted,
	};
	const acceptable = ({ defects, layout }: SettledLayout) =>
		!fewer(kept.defects, defects) && routesNoWorse(layout, kept.layout, false, false, false, false);
	const repair =
		!hangs &&
		!acceptable(unrepaired) &&
		repairable &&
		crossed &&
		(!structure.zoned || !zoneWraps.has(TOP_LEVEL)) &&
		arrowCrossings(rerouted.edgeArrows) === arrowCrossings(kept.layout.edgeArrows) + 1
			? repairCrossings(search.layoutGraph, renderOptions, levels[0]!, unrepaired, defectsOf, fewer)
			: undefined;
	const repaired =
		repair !== undefined &&
		acceptable(repair) &&
		drawnNoWorse(search, repair.layout, kept.layout, !structure.zoned);
	const { arrangement, defects, layout } = repaired ? repair : unrepaired;
	if (!repaired && !acceptable(unrepaired)) return undefined;
	// A row of frames wraps only where, as drawn, it reads no worse than the
	// row in every way a repaired plan must, and draws no more reader
	// findings, port jogs included; failing that, the next plan is tried.
	if (!repaired && !structure.zoned && !drawnNoWorse(search, layout, kept.layout, true))
		return undefined;
	return { arrangement, defects, layout, repaired };
}

// A band of frames rises to the blocks it lies under (Wrap.rise) where that
// moves it at all, as planned, and routes and draws no worse than the plan
// as laid out.
function risenBands(
	search: LayoutSearch,
	structure: GroupStructure,
	chosen: ScoredLayout,
): ScoredLayout {
	const { renderOptions, levels } = search;
	const top = chosen.arrangement.zoneWraps?.get(TOP_LEVEL);
	const arrangement = top && {
		...chosen.arrangement,
		zoneWraps: new Map([...chosen.arrangement.zoneWraps!, [TOP_LEVEL, { ...top, rise: true }]]),
	};
	const planned = (option: Arrangement) =>
		positionLayout(search.layoutGraph, new Map(), new Map(), option)
			.nodes.map((node) => `${node.x},${node.y}`)
			.join(" ");
	if (
		!structure.zoned &&
		top &&
		arrangement &&
		!top.rise &&
		planned(arrangement) !== planned(chosen.arrangement)
	) {
		const layout = layoutDiagram(search.layoutGraph, renderOptions, levels[0]!, arrangement);
		const defects = defectsOf(layout);
		if (
			!fewer(chosen.defects, defects) &&
			routesNoWorse(layout, chosen.layout, false, false, false, false) &&
			drawnNoWorse(search, layout, chosen.layout, true)
		)
			return { arrangement, defects, layout, score: zoneScore(search, layout) };
	}
	return chosen;
}

// A line into a hanging band that runs around a step of the target's rank
// to reach it is kept when that routes no worse, hooks or detours no line
// more, and draws the lines shorter in total.
function routeAroundRanks(search: LayoutSearch): void {
	const diagram = search.layoutGraph.input;
	const { renderOptions, levels } = search;
	const cuts = zoneCutEdges(search.layoutGraph, search.best.arrangement.zoneWraps);
	if (
		search.best.arrangement.zoneWraps &&
		!search.best.arrangement.aroundRanks &&
		search.best.layout.routedEdges.some(
			({ edge, source, target }) =>
				cuts.has(edge.id) &&
				behindRankStep(source, target, search.best.layout.nodeShapes, diagram.layout.direction),
		)
	) {
		const arrangement = { ...search.best.arrangement, aroundRanks: true };
		const layout = layoutDiagram(search.layoutGraph, renderOptions, levels[0]!, arrangement);
		const defects = defectsOf(layout);
		const total = ({ edgeArrows }: DiagramLayout) =>
			edgeArrows.reduce((sum, arrow) => sum + routeLength(arrow.points), 0);
		if (
			!fewer(search.best.defects, defects) &&
			routesNoWorse(layout, search.best.layout, false, false) &&
			hookedRoutes(layout) <= hookedRoutes(search.best.layout) &&
			detouredLines(layout.edgeArrows) <= detouredLines(search.best.layout.edgeArrows) &&
			total(layout) < total(search.best.layout) - AXIS_ALIGNED_EPSILON
		)
			search.best = { arrangement, defects, layout };
	}
}

// A line alongside a node in a zone, nearer than the corridor gap, moves out
// to the gap last (clearOutlines). Where the zone's outline leaves it no lane
// there, the zone grows, once every other choice is made, where that routes
// no worse and leaves fewer such zones.
function growRoomlessZones(search: LayoutSearch): void {
	const { renderOptions, levels, orthogonal } = search;
	const roomless =
		orthogonal && search.best.layout.groups?.zoned
			? zonesWithoutAlongsideRoom(clearedLast(search, finished(search, search.best.layout)))
			: new Set<string>();
	if (roomless.size > 0) {
		const zoneSlack = new Map(search.best.arrangement.zoneSlack ?? []);
		for (const id of roomless) zoneSlack.set(id, (zoneSlack.get(id) ?? 0) + GROUP_SLACK);
		const arrangement = { ...search.best.arrangement, zoneSlack };
		const layout = layoutDiagram(search.layoutGraph, renderOptions, levels[0]!, arrangement);
		const defects = defectsOf(layout);
		if (
			!fewer(search.best.defects, defects) &&
			routesNoWorse(layout, search.best.layout, false, false) &&
			zonesWithoutAlongsideRoom(clearedLast(search, finished(search, layout))).size < roomless.size
		)
			search.best = { arrangement, defects, layout };
	}
}
