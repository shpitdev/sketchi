import { Predicate, Record } from "effect";
import type { FlowchartRequestedShape } from "./diagram-schemas";

const REQUESTED_SHAPES = new Map<unknown, FlowchartRequestedShape>([
	["rectangle", "rectangle"],
	["diamond", "diamond"],
	["oval", "oval"],
	["ellipse", "oval"],
]);

export function requestedShapeNamed(name: unknown): FlowchartRequestedShape | undefined {
	return REQUESTED_SHAPES.get(name);
}

export function withOutlineAsRequestedShape(node: unknown): unknown {
	if (!Predicate.isObject(node) || node["shape"] === "diamond") return node;
	const { shape, ...rest } = node;
	const requestedShape = requestedShapeNamed(shape);
	return requestedShape ? { requestedShape, ...rest } : node;
}

export function readRequestedShapes(input: unknown): unknown {
	if (!Predicate.isObject(input)) return input;
	const spec = input["spec"];
	if (!Predicate.isObject(spec) || !Predicate.isObject(spec["nodes"])) return input;
	return {
		...input,
		spec: { ...spec, nodes: Record.map(spec["nodes"], withOutlineAsRequestedShape) },
	};
}
