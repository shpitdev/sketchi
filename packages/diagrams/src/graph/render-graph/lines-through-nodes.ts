import {
	type Arrangement,
	type DiagramLayout,
	type PositionedLayout,
	type SideOverrides,
} from "../layout-types";
import { layoutDiagram } from "../layout-attempt";
import { routeNodeCrossingCount } from "../route-geometry";
import { lowerScore } from "../route-polish/polish-scores";
import {
	type LayoutSearch,
	CLEAR_ARRANGEMENT,
	defectsOf,
	fewer,
	routed,
	routePinned,
} from "./layout-search";
import { polishAndClear } from "./polish-and-clear";

const SIDES = ["top", "right", "bottom", "left"] as const;

const LINES_MOVED = 2;

export function moveLinesOffNodes(search: LayoutSearch, drawn: DiagramLayout): DiagramLayout {
	if (!search.orthogonal) return drawn;
	return withOtherSides(drawn, (layout, sideChanges) => {
		const { arrangement } = search.best;
		const settled = sideChanges.map((sides) => {
			const changed: Arrangement = {
				...arrangement,
				sides: new Map([...(arrangement.sides ?? []), ...sides]),
			};
			const attempt = layoutDiagram(
				search.layoutGraph,
				search.renderOptions,
				search.levels[0]!,
				changed,
			);
			return { arrangement: changed, defects: defectsOf(attempt), layout: attempt };
		});
		const clearest = clearestOfNodes(
			settled.map((attempt) => attempt.layout),
			layout,
		);
		if (!clearest) return undefined;
		const retry = { ...search, best: settled.find((attempt) => attempt.layout === clearest)! };
		const polished = polishAndClear(retry);
		if (!clearerOfNodes(polished, layout)) return undefined;
		[search.best, search.layoutGraph] = [retry.best, retry.layoutGraph];
		return polished;
	});
}

export function movePinnedLinesOffNodes(
	search: LayoutSearch,
	positioned: PositionedLayout,
	drawn: DiagramLayout,
): DiagramLayout {
	if (!search.orthogonal) return drawn;
	return withOtherSides(drawn, (layout, sideChanges) =>
		clearestOfNodes(
			sideChanges.map((sides) =>
				routePinned(search, positioned, search.levels[0]!, {
					...CLEAR_ARRANGEMENT,
					sides: new Map([...sidesOf(layout), ...sides]),
				}),
			),
			layout,
		),
	);
}

function withOtherSides(
	drawn: DiagramLayout,
	redrawn: (
		layout: DiagramLayout,
		sideChanges: readonly SideOverrides[],
	) => DiagramLayout | undefined,
): DiagramLayout {
	const arrowsEndOnZones = drawn.groups?.zoned === true && drawn.groups.composites.size > 0;
	if (!arrowsEndOnZones) return drawn;
	let layout = drawn;
	for (let moved = 0; moved < LINES_MOVED; moved += 1) {
		const [through] = linesThroughNodes(layout);
		if (through === undefined) break;
		const sides = sidesOf(layout).get(through)!;
		const [leaving, arriving] = (["sourceEdge", "targetEdge"] as const).map((end) =>
			SIDES.filter((side) => side !== sides[end]).map(
				(side) => new Map([[through, { ...sides, [end]: side }]]),
			),
		);
		const cleared = redrawn(layout, leaving!) ?? redrawn(layout, arriving!);
		if (!cleared) break;
		layout = cleared;
	}
	return layout;
}

function sidesOf({ routedEdges }: DiagramLayout): SideOverrides {
	return new Map(
		routedEdges.map(({ edge, sourceEdge, targetEdge }) => [edge.id, { sourceEdge, targetEdge }]),
	);
}

function linesThroughNodes({ edgeArrows, nodeShapes }: DiagramLayout): Set<string> {
	return new Set(
		edgeArrows
			.filter(
				({ points, sourceNodeId, targetNodeId }) =>
					routeNodeCrossingCount(
						points,
						nodeShapes.filter(({ nodeId }) => nodeId !== sourceNodeId && nodeId !== targetNodeId),
						new Set(),
					) > 0,
			)
			.map((arrow) => arrow.edgeId),
	);
}

function clearerOfNodes(candidate: DiagramLayout, layout: DiagramLayout): boolean {
	const [through, before] = [linesThroughNodes(candidate), linesThroughNodes(layout)];
	return (
		through.size < before.size &&
		[...through].every((edgeId) => before.has(edgeId)) &&
		!fewer(defectsOf(layout), defectsOf(candidate))
	);
}

function clearestOfNodes(
	candidates: readonly DiagramLayout[],
	layout: DiagramLayout,
): DiagramLayout | undefined {
	const score = (candidate: DiagramLayout) => [
		linesThroughNodes(candidate).size,
		...routed(candidate, true),
	];
	return candidates
		.filter((candidate) => clearerOfNodes(candidate, layout))
		.reduce<DiagramLayout | undefined>(
			(best, candidate) => (best && !lowerScore(score(candidate), score(best)) ? best : candidate),
			undefined,
		);
}
