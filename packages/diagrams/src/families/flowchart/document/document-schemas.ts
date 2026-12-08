import { Schema } from "effect";
import { DrawnIconSchema } from "@sketchi/drawing";
import {
	FLOWCHART_NODE_SHAPES,
	FLOWCHART_ZONE_KINDS,
	FlowchartNodeColorSchema,
} from "./diagram-schemas";

export const FLOWCHART_DIRECTIONS = ["TB", "LR"] as const;

const Label = Schema.NonEmptyString.annotate({ message: "Expected a non-empty label" });
const Id = Schema.NonEmptyString;

/**
 * One end of an edge: a node id, or several, which draws one edge per id
 * ("web + api → RDS" is [["web", "api"], "rds"]).
 */
export const FlowchartEdgeEndSchema = Schema.Union([
	Id,
	Schema.Array(Id).check(Schema.isMinLength(1, { message: "Expected at least one node id" })),
]);
export type FlowchartEdgeEnd = typeof FlowchartEdgeEndSchema.Type;

/** [from, to] or [from, to, label]. The pair is the edge's identity. */
export const FlowchartDocumentEdgeSchema = Schema.Tuple([
	FlowchartEdgeEndSchema,
	FlowchartEdgeEndSchema,
	Schema.optionalKey(Schema.String),
]);
export type FlowchartDocumentEdge = typeof FlowchartDocumentEdgeSchema.Type;

/** A node's logo: a product name or slug, a drawn icon, or null for none. */
export const FlowchartNodeIconSchema = Schema.NullOr(
	Schema.Union([Schema.NonEmptyString, DrawnIconSchema]),
);

/** A node's details beyond its label. */
const FlowchartDocumentNodeDetailsSchema = Schema.Struct({
	label: Label,
	/** A smaller subtitle drawn under the label. */
	note: Schema.optionalKey(Schema.NonEmptyString),
	/**
	 * Draw an infrastructure node as a database, queue, document or storage bucket, or
	 * any step as a decision diamond.
	 */
	shape: Schema.optionalKey(Schema.Literals([...FLOWCHART_NODE_SHAPES, "diamond"])),
	/** A product name or slug whose logo the node draws, or a drawn icon; null draws none. */
	icon: Schema.optionalKey(FlowchartNodeIconSchema),
	/** The innermost group containing this node; unioned with groups’ member lists. */
	group: Schema.optionalKey(Schema.NonEmptyString),
	/** The id of the lane of whoever does the step, in a flowchart with lanes. */
	lane: Schema.optionalKey(Schema.NonEmptyString),
	/** A palette color the node draws in: red, orange, yellow, green, blue, purple or gray. */
	color: Schema.optionalKey(FlowchartNodeColorSchema),
});
export interface FlowchartDocumentNodeDetails extends Schema.Schema.Type<
	typeof FlowchartDocumentNodeDetailsSchema
> {}

/** A node: its label, or its details. */
export const FlowchartDocumentNodeSchema = Schema.Union([
	Label,
	FlowchartDocumentNodeDetailsSchema,
]);
export type FlowchartDocumentNode = typeof FlowchartDocumentNodeSchema.Type;

/** A labeled region that holds nodes and other groups; kind says what an architecture zone stands for. */
const FlowchartDocumentGroupSchema = Schema.Struct({
	label: Label,
	kind: Schema.optionalKey(Schema.Literals(FLOWCHART_ZONE_KINDS)),
	/** The node and group ids inside it, at any depth. */
	contains: Schema.optionalKey(Schema.Array(Id)),
});
export interface FlowchartDocumentGroup extends Schema.Schema.Type<
	typeof FlowchartDocumentGroupSchema
> {}

/**
 * A swimlane's label: a full-length band for one actor, drawn in declared order. Each node
 * names its own lane, so a step sits with whoever does it.
 */
const FlowchartDocumentLaneSchema = Label;
export type FlowchartDocumentLane = typeof FlowchartDocumentLaneSchema.Type;

/**
 * Logos for the products node labels name: true draws Sketchi's hand-drawn marks,
 * "exact" the original marks, false or absent none.
 */
export const FlowchartLogosSchema = Schema.Union([Schema.Boolean, Schema.Literal("exact")]);

/**
 * The flowchart document: the one shape every surface reads and writes. MCP's
 * buildFlowchart, the CLI, Studio and the hosted generate model all author it, and
 * edits change it by id. Nodes are an id → label map, edges are [from, to, label?]
 * pairs, and containers list what they hold. A node's role (entry, step,
 * decision, end) is read from its edges; nobody declares it.
 */
export const FlowchartDocumentSchema = Schema.Struct({
	id: Schema.optionalKey(Schema.NonEmptyString),
	title: Schema.NonEmptyString,
	direction: Schema.optionalKey(Schema.Literals(FLOWCHART_DIRECTIONS)),
	/** Lines drawn as curves along their routes, keeping every routing guarantee. */
	curved: Schema.optionalKey(Schema.Boolean),
	logos: Schema.optionalKey(FlowchartLogosSchema),
	nodes: Schema.Record(Schema.String, FlowchartDocumentNodeSchema),
	edges: Schema.Array(FlowchartDocumentEdgeSchema),
	groups: Schema.optionalKey(Schema.Record(Schema.String, FlowchartDocumentGroupSchema)),
	lanes: Schema.optionalKey(Schema.Record(Schema.String, FlowchartDocumentLaneSchema)),
});
export interface FlowchartDocument extends Schema.Schema.Type<typeof FlowchartDocumentSchema> {}

/** The label of a node value. */
export function flowchartNodeLabel(node: FlowchartDocumentNode): string {
	return typeof node === "string" ? node : node.label;
}

/** A node value's details, a bare label read as { label }. */
export function flowchartNodeDetails(node: FlowchartDocumentNode): FlowchartDocumentNodeDetails {
	return typeof node === "string" ? { label: node } : node;
}

/** Decode unknown input as a flowchart document, every schema problem at once. */
export const decodeFlowchartDocument = Schema.decodeUnknownResult(FlowchartDocumentSchema, {
	errors: "all",
});
