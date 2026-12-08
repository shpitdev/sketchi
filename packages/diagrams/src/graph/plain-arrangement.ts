/** What flow and lane placement share: node sizes before ranking, the plain arrangement and the band limits a wrap keeps to. */
import { type CanvasShapeElement as NodeSceneElement } from "@sketchi/drawing";
import {
	MIN_NODE_WIDTH,
	MAX_LABEL_LINE_UNITS,
	createNodeShape,
	branches,
	branchLabelMetrics,
	markerSize,
	squareChoice,
} from "./measure";
import { PORT_SPACING, PORT_PADDING, ARRIVAL_SPACING } from "./port-geometry";
import { type FlowGraph, outgoingEdges, incomingEdges } from "./topology";
import { type Wrap, type Arrangement } from "./layout-types";

/**
 * Each node's shape, at least its minimum size and wide enough across the flow
 * for a port per connection, sized before ranking so clamping never merges
 * endpoints.
 */
export function sizedShapes(
	flow: FlowGraph,
	minimumSizes: ReadonlyMap<string, { width: number; height: number }>,
	vertical: boolean,
	minimumWidth = MIN_NODE_WIDTH,
	lineUnits = MAX_LABEL_LINE_UNITS,
): Map<string, NodeSceneElement> {
	return new Map(
		flow.nodes.map((node) => {
			const originalShape = createNodeShape(node, minimumWidth, lineUnits);
			const minimum = minimumSizes.get(node.id);
			const shape = {
				...originalShape,
				width: Math.max(originalShape.width, minimum?.width ?? 0),
				height: Math.max(originalShape.height, minimum?.height ?? 0),
			};
			// Allocate enough port capacity before ranking; clamping must never merge endpoints.
			// A self-loop takes a corner of its own, and a marker keeps one port per side.
			const outgoing = outgoingEdges(flow, node.id).filter((e) => e.target !== node.id);
			const connections =
				incomingEdges(flow, node.id).filter((e) => e.source !== node.id).length + outgoing.length;
			const pitch =
				!branches(node.kind) && outgoing.length > 1 && outgoing.some((e) => e.label)
					? Math.max(
							PORT_SPACING,
							...outgoing.map((e) => {
								const metrics = branchLabelMetrics(e);
								return (vertical ? metrics.width : metrics.height) + 24;
							}),
						)
					: PORT_SPACING;
			// A state keeps room beside each labeled departure for its label alone.
			const labeled = outgoing.filter((e) => e.label);
			const portBreadth =
				markerSize(node) !== undefined
					? 0
					: node.kind === "state"
						? PORT_PADDING * 2 +
							labeled.reduce((sum, e) => {
								const metrics = branchLabelMetrics(e);
								return sum + (vertical ? metrics.width : metrics.height) + 24;
							}, 0) +
							Math.max(0, connections - labeled.length - 1) * ARRIVAL_SPACING
						: PORT_PADDING * 2 + Math.max(0, connections - 1) * pitch;
			return [
				node.id,
				node.kind === "choice" && !node.label
					? squareChoice(shape, portBreadth)
					: {
							...shape,
							...(vertical
								? { width: Math.max(shape.width, portBreadth) }
								: { height: Math.max(shape.height, portBreadth) }),
						},
			];
		}),
	);
}

export const NO_WRAP: Wrap = { bandOf: new Map(), continuations: new Set() };

/** A wrapped flow takes the fewest bands that bring it within this aspect, if any do. */
export const WRAP_TARGET_ASPECT = 2;

export const MAX_BANDS = 6;

/** Bands sit farther apart than ranks so each reads as its own row or column. */
export const BAND_GAP = 144;

export const PLAIN_ARRANGEMENT: Arrangement = {
	crossingRepair: false,
	reorder: false,
	wrap: NO_WRAP,
};
