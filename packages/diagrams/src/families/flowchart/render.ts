import { type CanvasShapeKind, type CanvasSpec } from "@sketchi/drawing";
import { type GraphInput } from "../../graph/graph-input";
import { renderGraphDiagram } from "../../graph/render-graph/render-graph";
import {
	FLOWCHART_NODE_COLORS,
	type FlowchartDiagram,
	type FlowchartNodeShape,
	type FlowchartRequestedShape,
} from "./document/diagram-schemas";

const SHAPES: Readonly<Record<FlowchartNodeShape, CanvasShapeKind>> = {
	database: "cylinder",
	queue: "pipe",
	document: "document",
	storage: "bucket",
};

const REQUESTED_SHAPES: Readonly<Record<FlowchartRequestedShape, CanvasShapeKind>> = {
	rectangle: "rectangle",
	oval: "ellipse",
	diamond: "diamond",
};

export function renderFlowchartDiagram(diagram: FlowchartDiagram): CanvasSpec {
	const graph: GraphInput = {
		nodes: diagram.nodes.map((node) => ({
			id: node.id,
			label: node.label,
			kind: node.kind,
			shape: node.requestedShape
				? REQUESTED_SHAPES[node.requestedShape]
				: node.shape
					? SHAPES[node.shape]
					: node.kind === "decision"
						? "diamond"
						: node.kind === "start" || node.kind === "end"
							? "ellipse"
							: "rectangle",
			...(node.description ? { description: node.description } : {}),
			...(node.group ? { group: node.group } : {}),
			...(node.lane ? { lane: node.lane } : {}),
			...(node.icon ? { icon: node.icon } : {}),
			...(node.color
				? {
						paint: {
							strokeColor: FLOWCHART_NODE_COLORS[node.color].stroke,
							fillColor: FLOWCHART_NODE_COLORS[node.color].fill,
							fillStyle: "solid" as const,
						},
					}
				: {}),
		})),
		edges: diagram.edges.map((edge) => ({
			id: edge.id,
			source: edge.source,
			target: edge.target,
			...(edge.label === undefined ? {} : { label: edge.label }),
		})),
		...(diagram.groups ? { groups: diagram.groups } : {}),
		...(diagram.lanes ? { lanes: diagram.lanes } : {}),
		layout: diagram.layout,
	};
	if (!diagram.nodes.some((node) => node.position)) return renderGraphDiagram(graph, diagram);
	const pins = new Map(
		diagram.nodes.flatMap(({ id, position }) => (position ? [[id, position] as const] : [])),
	);
	return renderGraphDiagram(graph, diagram, { pins });
}
