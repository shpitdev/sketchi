import { type DiagramLayout } from "../layout-types";
import { center, pointOnEdge } from "../port-geometry";
import {
	type CanvasConnectorElement as ArrowSceneElement,
	type CanvasPoint as ScenePoint,
	AXIS_ALIGNED_EPSILON,
	type CanvasShapeElement as NodeSceneElement,
} from "@sketchi/drawing";
import { type GraphRenderOptions } from "../graph-options";

/**
 * A steep straight line at a diamond's side vertex has a tangent focus: the
 * native binding can settle inside the shape. Half a drawing unit along the
 * facing diagonal gives it an interior focus without taking a neighboring
 * port's space. A full port inset can make nearby arrival heads touch.
 * Square departures and explicitly pinned ports keep their chosen point.
 */
function straightDiamondPort(
	node: NodeSceneElement,
	point: ScenePoint,
	toward: ScenePoint,
): ScenePoint {
	if (node.shape !== "diamond") return point;
	const middle = center(node);
	if (
		point.y !== middle.y ||
		Math.abs(Math.abs(point.x - middle.x) - node.width / 2) > AXIS_ALIGNED_EPSILON ||
		Math.abs(toward.y - point.y) * node.width <= Math.abs(toward.x - point.x) * node.height
	)
		return point;
	return pointOnEdge(
		node,
		point.x < middle.x ? "left" : "right",
		Math.sign(toward.y - point.y) * Math.min(0.5, node.height / 4),
	);
}

/** Resolve native-stable straight endpoints once after choosing and polishing the layout.
 * Re-ranking on subpixel endpoint clearance changes otherwise unrelated ports and lanes. */
export function straightEndsOffVertices(
	layout: DiagramLayout,
	options: GraphRenderOptions,
): ArrowSceneElement[] {
	const nodes = new Map(layout.nodeShapes.map((node) => [node.nodeId, node]));
	return layout.edgeArrows.map((arrow) => {
		if (arrow.points.length !== 2) return arrow;
		const [start, end] = arrow.points;
		const source = nodes.get(arrow.sourceNodeId);
		const target = nodes.get(arrow.targetNodeId);
		const from =
			source && !options.anchors?.has(`${arrow.edgeId}:source`)
				? straightDiamondPort(source, start, end!)
				: start;
		const to =
			target && !options.anchors?.has(`${arrow.edgeId}:target`)
				? straightDiamondPort(target, end!, start)
				: end!;
		return from === start && to === end ? arrow : { ...arrow, points: [from, to] };
	});
}
