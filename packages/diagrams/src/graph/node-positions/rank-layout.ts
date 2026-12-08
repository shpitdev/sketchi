import { type CanvasShapeElement as NodeSceneElement } from "@sketchi/drawing";
import { branches, branchLabelMetrics } from "../measure";
import {
	HORIZONTAL_GAP,
	VERTICAL_GAP,
	PORT_SPACING,
	portKey,
	FACING_LANES,
	FORWARD_SIDE,
	ROUTE_STUB_LENGTH,
	OPPOSITE_EDGE,
} from "../port-geometry";
import { type RankedFlow, rankOrder, flowEdges, type GraphLayout } from "../topology";
import { type LayoutDirection, type ConnectionEdge, type RankMetric } from "../layout-types";
import { laned } from "../lane-positions";
import { sizedShapes } from "../plain-arrangement";

export function rankLayout(
	flow: RankedFlow,
	direction: LayoutDirection,
	minimumSizes: ReadonlyMap<string, { width: number; height: number }>,
	stubReach: ReadonlyMap<string, number>,
	reorder = false,
	spreadFacing = false,
	thorough = false,
	throughBlocks = false,
) {
	const vertical = direction === "TB" || direction === "BT";
	// Neighbors in a rank keep room for the stubs on their facing sides, so a long
	// labeled stub never reaches the next node or meets its stub head-on, and,
	// spread, a lane for each line beyond its stub (Arrangement.spreadFacing).
	const [lowSide, highSide]: readonly [ConnectionEdge, ConnectionEdge] = vertical
		? ["left", "right"]
		: ["top", "bottom"];
	const gapBetween = (left: NodeSceneElement, right: NodeSceneElement) => {
		const high = stubReach.get(portKey(left.nodeId, highSide)) ?? 0;
		const low = stubReach.get(portKey(right.nodeId, lowSide)) ?? 0;
		return Math.max(
			HORIZONTAL_GAP,
			high + low + (spreadFacing && high > 0 && low > 0 ? FACING_LANES : PORT_SPACING),
		);
	};
	const shapesByNodeId = sizedShapes(flow, minimumSizes, vertical);
	const feedbackEdges = flow.feedback;
	const order = rankOrder(flow, throughBlocks);
	const rankByNodeId = order.ranks;
	const selected = reorder ? (thorough ? order.sifted!.real : order.reduced!.real) : order.plain;
	const rankedShapes = new Map(
		[...selected].map(([rank, ids]) => [rank, ids.map((id) => shapesByNodeId.get(id)!)]),
	);
	const ranks = Array.from(rankedShapes.entries()).sort(([left], [right]) => left - right);
	const rankMetrics: RankMetric[] = ranks.map(([rank, shapes]) => {
		const breadth = shapes.reduce(
			(sum, shape, index) =>
				sum +
				(vertical ? shape.width : shape.height) +
				(index > 0 ? gapBetween(shapes[index - 1]!, shape) : 0),
			0,
		);
		const depth = Math.max(...shapes.map((shape) => (vertical ? shape.height : shape.width)));

		return { breadth, depth, rank, shapes };
	});

	const forwardSide = FORWARD_SIDE[direction];
	const reachOf = (shapes: readonly NodeSceneElement[], side: ConnectionEdge) =>
		Math.max(0, ...shapes.map((shape) => stubReach.get(portKey(shape.nodeId, side)) ?? 0));
	const gapAfter = rankMetrics.map((metric, rankIndex) => {
		// Horizontal labels lengthen the departure stub. Reserve room for the
		// opposing arrival stub and a routing lane instead of forcing them to overlap.
		const labelGap = vertical
			? 0
			: Math.max(
					0,
					...flowEdges(flow)
						.filter(
							(edge) =>
								metric.shapes.some((shape) => shape.nodeId === edge.source) &&
								edge.label &&
								edge.source !== edge.target,
						)
						.map(
							(edge) =>
								branchLabelMetrics(edge, branches(shapesByNodeId.get(edge.source)?.kind)).width +
								16 +
								ROUTE_STUB_LENGTH * 2,
						),
				);
		const next = rankMetrics[rankIndex + 1];
		const stubGap =
			next && stubReach.size > 0
				? reachOf(metric.shapes, forwardSide) +
					reachOf(next.shapes, OPPOSITE_EDGE[forwardSide]) +
					PORT_SPACING
				: 0;
		return Math.max(VERTICAL_GAP, labelGap, stubGap);
	});

	return {
		feedbackEdges,
		gapAfter,
		gapBetween,
		highSide,
		lowSide,
		rankByNodeId,
		rankMetrics,
		reachOf,
		vertical,
	};
}

/** A column at least this tall for its breadth that cannot wrap tightens its rank gaps... */
export const COMPACT_ASPECT = 2.3;

/**
 * ...those only straight lines cross to this, room for a label beside an
 * arrowhead, and those lines turn in to the stubs either side of each turn.
 */
export const COMPACT_GAP = 56;

export const ACROSS_DIRECTION: Readonly<Record<LayoutDirection, LayoutDirection>> = {
	TB: "LR",
	BT: "LR",
	LR: "TB",
	RL: "TB",
};

export function reordersRanks(layoutGraph: GraphLayout): boolean {
	const diagram = layoutGraph.input;
	if (laned(diagram)) return false;
	const structure = layoutGraph.groups;
	const layouts = structure
		? [structure.top, ...structure.groups.map((group) => group.flow)]
		: layoutGraph.ranks
			? [layoutGraph.ranks]
			: [];
	return layouts.some((flow) => {
		const { plain, reduced } = flow.order;
		return [...plain].some(([rank, ids]) =>
			ids.some((id, index) => reduced?.real.get(rank)?.[index] !== id),
		);
	});
}

export function skipsRanks(layoutGraph: GraphLayout, crossings: number): boolean {
	const diagram = layoutGraph.input;
	if (laned(diagram) || layoutGraph.groups) return false;
	const sifted = layoutGraph.ranks?.order.sifted;
	return sifted !== undefined && sifted.virtual.size > 0 && sifted.crossings < crossings;
}
