import {
	type CanvasSpec,
	type DiagramStyle,
	type CanvasFrameElement as FrameSceneElement,
	CANVAS_SPEC_VERSION,
} from "@sketchi/drawing";
import { type GraphInput } from "../graph-input";
import { type GraphRenderOptions } from "../graph-options";
import { arrowCrossings } from "../layout-defects";
import { reordersRanks } from "../node-positions/rank-layout";
import { laned } from "../lane-positions";
import { branchLabels } from "../branch-labels";
import { straightEndsOffVertices } from "../route-polish/straight-ends";
import {
	nodeTexts,
	withGroupFrames,
	drawnMarker,
	laneElements,
	zoneElements,
	normalizeSceneOrigin,
	sceneBounds,
} from "../scene-elements";
import { curvedScene } from "../curved-routes";
import { withReducedRanks } from "../topology";
import { type LayoutSearch, consider, settleWithPolishFallback } from "./layout-search";
import { wrapFlow, layGroupsAcrossFlow } from "./wrap-flow";
import { wrapZones } from "./wrap-zones";
import { polishAndClear } from "./polish-and-clear";

export function renderGraphDiagram(
	diagram: GraphInput,
	presentation: { readonly id: string; readonly title: string; readonly style: DiagramStyle },
	renderOptions: GraphRenderOptions = {},
): CanvasSpec {
	if (diagram.layout.edgeRouting === "curved")
		return curvedScene(
			renderGraphDiagram(
				{ ...diagram, layout: { ...diagram.layout, edgeRouting: "orthogonal" } },
				presentation,
				renderOptions,
			),
		);
	const search = settleWithPolishFallback(diagram, renderOptions);
	repairInitialCrossings(search);
	const tooLongBeforeWrap = wrapFlow(search);
	layGroupsAcrossFlow(search, tooLongBeforeWrap);
	wrapZones(search);
	const layout = polishAndClear(search);
	const { groups, lanes, routedEdges } = layout;
	const routedArrows =
		diagram.layout.edgeRouting === "straight"
			? straightEndsOffVertices(layout, renderOptions)
			: [...layout.edgeArrows];
	const descriptions = new Map(
		diagram.nodes.flatMap((node) =>
			node.description ? [[node.id, node.description] as const] : [],
		),
	);
	const drawnNodes = nodeTexts(layout.nodeShapes, descriptions);
	const drawn = {
		arrows: routedArrows,
		frames: [] as FrameSceneElement[],
		labels: [
			...drawnNodes.texts,
			...branchLabels(routedArrows, routedEdges, layout.nodeShapes, groups, true, lanes),
		],
		nodes: drawnNodes.nodes,
	};
	const framed = groups && !groups.zoned ? withGroupFrames(groups, drawn, routedEdges) : drawn;
	const { arrows: edgeArrows, frames, labels } = framed;
	const nodeShapes = framed.nodes.flatMap((shape) =>
		drawnMarker(shape, presentation.style.accentColor),
	);
	// Lanes sit under everything, each band, then its header and the header's name;
	// zones likewise, outermost first, each outline then its label.
	const lane = lanes
		? laneElements(lanes)
		: groups?.zoned
			? zoneElements(groups, presentation.style.accentColor)
			: [];
	const elements = normalizeSceneOrigin([
		...lane,
		...frames,
		...edgeArrows,
		...nodeShapes,
		...labels,
	]);
	const bounds = sceneBounds(elements);
	const zOrder = [
		...lane.map((element) => element.id),
		...frames.map((element) => element.id),
		...nodeShapes.map((element) => element.id),
		...labels.map((element) => element.id),
		...edgeArrows.map((element) => element.id),
	];

	return {
		kind: "canvas",
		version: CANVAS_SPEC_VERSION,
		diagramId: presentation.id,
		title: presentation.title,
		width: bounds.width,
		height: bounds.height,
		accentColor: presentation.style.accentColor,
		backgroundColor: presentation.style.backgroundColor,
		elements,
		layers: [],
		layouts: [],
		zOrder,
	};
}

function repairInitialCrossings(search: LayoutSearch): void {
	const diagram = search.layoutGraph.input;
	const { repairable } = search;

	// Crossing repairs are tried only where the polished router crossed: arrival
	// order and moved arrivals stay when they route no worse, and reordered ranks
	// only when they route with fewer crossings.
	if (repairable && arrowCrossings(search.best.layout.edgeArrows, false) > 0)
		consider(search, { ...search.best.arrangement, crossingRepair: true }, false);
	if (repairable && !laned(diagram) && arrowCrossings(search.best.layout.edgeArrows, false) > 0) {
		search.layoutGraph = withReducedRanks(search.layoutGraph);
		if (reordersRanks(search.layoutGraph))
			consider(search, { ...search.best.arrangement, reorder: true }, true);
	}
}
