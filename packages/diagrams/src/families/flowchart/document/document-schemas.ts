import { Schema } from "effect";
import { DrawnIconSchema } from "@sketchi/drawing";
import {
	FLOWCHART_NODE_SHAPES,
	FLOWCHART_ZONE_KINDS,
	FlowchartDepictsSchema,
	FlowchartNodeColorSchema,
	FlowchartNodePositionSchema,
	FlowchartRequestedShapeSchema,
} from "./diagram-schemas";

export const FLOWCHART_DIRECTIONS = ["TB", "LR"] as const;

const Label = Schema.NonEmptyString.annotate({ message: "Expected a non-empty label" });
const Id = Schema.NonEmptyString;

export const FlowchartEdgeEndSchema = Schema.Union([
	Id,
	Schema.Array(Id).check(Schema.isMinLength(1, { message: "Expected at least one node id" })),
]);
export type FlowchartEdgeEnd = typeof FlowchartEdgeEndSchema.Type;

// The [from, to] pair is the edge's identity.
export const FlowchartDocumentEdgeSchema = Schema.Tuple([
	FlowchartEdgeEndSchema,
	FlowchartEdgeEndSchema,
	Schema.optionalKey(Schema.String),
]);
export type FlowchartDocumentEdge = typeof FlowchartDocumentEdgeSchema.Type;

export const FlowchartNodeIconSchema = Schema.NullOr(
	Schema.Union([Schema.NonEmptyString, DrawnIconSchema]),
);

const FlowchartDocumentNodeDetailsSchema = Schema.Struct({
	label: Label,
	note: Schema.optionalKey(Schema.NonEmptyString),
	shape: Schema.optionalKey(Schema.Literals([...FLOWCHART_NODE_SHAPES, "diamond"])),
	requestedShape: Schema.optionalKey(FlowchartRequestedShapeSchema),
	icon: Schema.optionalKey(FlowchartNodeIconSchema),
	group: Schema.optionalKey(Schema.NonEmptyString),
	lane: Schema.optionalKey(Schema.NonEmptyString),
	color: Schema.optionalKey(FlowchartNodeColorSchema),
	position: Schema.optionalKey(FlowchartNodePositionSchema),
});
export interface FlowchartDocumentNodeDetails extends Schema.Schema.Type<
	typeof FlowchartDocumentNodeDetailsSchema
> {}

export const FlowchartDocumentNodeSchema = Schema.Union([
	Label,
	FlowchartDocumentNodeDetailsSchema,
]);
export type FlowchartDocumentNode = typeof FlowchartDocumentNodeSchema.Type;

const FlowchartDocumentGroupSchema = Schema.Struct({
	label: Label,
	kind: Schema.optionalKey(Schema.Literals(FLOWCHART_ZONE_KINDS)),
	contains: Schema.optionalKey(Schema.Array(Id)),
});
export interface FlowchartDocumentGroup extends Schema.Schema.Type<
	typeof FlowchartDocumentGroupSchema
> {}

const FlowchartDocumentLaneSchema = Label;
export type FlowchartDocumentLane = typeof FlowchartDocumentLaneSchema.Type;

export const FlowchartLogosSchema = Schema.Union([Schema.Boolean, Schema.Literal("exact")]);

export const FlowchartDocumentSchema = Schema.Struct({
	id: Schema.optionalKey(Schema.NonEmptyString),
	title: Schema.NonEmptyString,
	depicts: Schema.optionalKey(FlowchartDepictsSchema),
	direction: Schema.optionalKey(Schema.Literals(FLOWCHART_DIRECTIONS)),
	curved: Schema.optionalKey(Schema.Boolean),
	logos: Schema.optionalKey(FlowchartLogosSchema),
	nodes: Schema.Record(Schema.String, FlowchartDocumentNodeSchema),
	edges: Schema.Array(FlowchartDocumentEdgeSchema),
	groups: Schema.optionalKey(Schema.Record(Schema.String, FlowchartDocumentGroupSchema)),
	lanes: Schema.optionalKey(Schema.Record(Schema.String, FlowchartDocumentLaneSchema)),
});
export interface FlowchartDocument extends Schema.Schema.Type<typeof FlowchartDocumentSchema> {}

export function flowchartNodeLabel(node: FlowchartDocumentNode): string {
	return typeof node === "string" ? node : node.label;
}

export function flowchartNodeDetails(node: FlowchartDocumentNode): FlowchartDocumentNodeDetails {
	return typeof node === "string" ? { label: node } : node;
}

export const decodeFlowchartDocument = Schema.decodeUnknownResult(FlowchartDocumentSchema, {
	errors: "all",
});
