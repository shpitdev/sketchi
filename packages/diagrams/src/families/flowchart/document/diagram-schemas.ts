import { Schema, Effect } from "effect";
import { DiagramIconRef, DiagramStyle, SKETCHI_DIAGRAM_STYLE } from "@sketchi/drawing";

function withDefault<S extends Schema.Top>(schema: S, value: S["Encoded"]) {
	return schema.pipe(Schema.withDecodingDefault(Effect.succeed(value)));
}
const NonEmptyString = Schema.NonEmptyString;
const Metadata = Schema.Record(Schema.String, Schema.Unknown);
const LayoutDirectionSchema = Schema.Literals(["TB", "BT", "LR", "RL"]);
const EdgeRoutingSchema = Schema.Literals(["straight", "orthogonal", "curved"]);

/**
 * What a group stands for in an architecture: a provider's cloud or an
 * on-premises data center, a corporate, on-premises or hybrid network, a
 * region, an availability zone, a VPC and its subnets, or a cluster and its
 * namespaces. Each draws its own way.
 */
export const FLOWCHART_ZONE_KINDS = [
	"cloud",
	"datacenter",
	"network",
	"region",
	"zone",
	"vpc",
	"subnet",
	"cluster",
	"namespace",
] as const;
export const FlowchartZoneKindSchema = Schema.Literals(FLOWCHART_ZONE_KINDS);
export type FlowchartZoneKind = typeof FlowchartZoneKindSchema.Type;

/**
 * A labeled region that holds nodes together, such as a team, a phase, or a
 * zone of an architecture. Nodes join one by setting `group` to its id, and a
 * group sits inside another by setting `parent` to that group's id. A group
 * with a parent or a kind draws as a zone: an outline styled by its kind, with
 * its label in a header strip inside it. Other groups draw as frames.
 */
export const FlowchartGroup = Schema.Struct({
	id: NonEmptyString,
	label: NonEmptyString,
	/** The id of the declared group this group sits inside. */
	parent: Schema.optional(NonEmptyString),
	kind: Schema.optional(FlowchartZoneKindSchema),
	/** A catalog mark drawn before the group's label, such as its platform's logo. */
	icon: Schema.optional(DiagramIconRef),
}).annotate({ identifier: "FlowchartGroup" });

export interface FlowchartGroup extends Schema.Schema.Type<typeof FlowchartGroup> {}

/**
 * A swimlane: a full-length band for one actor, such as a customer, a team or
 * a system, drawn in declared order. Nodes join one by setting `lane` to its
 * id; a diagram with lanes puts every node in one, and declares no groups.
 */
const FlowchartLane = Schema.Struct({
	id: NonEmptyString,
	label: NonEmptyString,
}).annotate({ identifier: "FlowchartLane" });

interface FlowchartLane extends Schema.Schema.Type<typeof FlowchartLane> {}

/**
 * Shapes an infrastructure node draws as in place of its kind's: a database
 * cylinder, a queue lying on its side, a document with a wavy foot, or object
 * storage as a bucket.
 */
export const FLOWCHART_NODE_SHAPES = ["database", "queue", "document", "storage"] as const;
export const FlowchartNodeShapeSchema = Schema.Literals(FLOWCHART_NODE_SHAPES);
export type FlowchartNodeShape = typeof FlowchartNodeShapeSchema.Type;

/**
 * Colors a node may take, each drawn as its stroke over a pale tint of it, so the label
 * stays readable.
 */
export const FLOWCHART_NODE_COLORS = {
	red: { stroke: "#dc2626", fill: "#fee2e2" },
	orange: { stroke: "#ea580c", fill: "#ffedd5" },
	yellow: { stroke: "#ca8a04", fill: "#fef9c3" },
	green: { stroke: "#16a34a", fill: "#dcfce7" },
	blue: { stroke: "#2563eb", fill: "#dbeafe" },
	purple: { stroke: "#7c3aed", fill: "#ede9fe" },
	gray: { stroke: "#6b7280", fill: "#f3f4f6" },
} as const;
export const FLOWCHART_NODE_COLOR_NAMES = Object.keys(
	FLOWCHART_NODE_COLORS,
) as (keyof typeof FLOWCHART_NODE_COLORS)[];
export const FlowchartNodeColorSchema = Schema.Literals(FLOWCHART_NODE_COLOR_NAMES);
export type FlowchartNodeColor = typeof FlowchartNodeColorSchema.Type;

const FlowchartLayout = Schema.Struct({
	direction: withDefault(LayoutDirectionSchema, "LR"),
	edgeRouting: withDefault(EdgeRoutingSchema, "orthogonal"),
}).annotate({ identifier: "FlowchartLayout" });

interface FlowchartLayout extends Schema.Schema.Type<typeof FlowchartLayout> {}

export const flowchartDiagramType = "flowchart" as const;

// A 60-step process with its start and ends, and room for the nodes a model adds.
export const FLOWCHART_MAX_NODES = 80;
export const FLOWCHART_MAX_EDGES = 120;
export const FLOWCHART_MAX_GROUPS = 8;
/** Zones nest at most this deep: a cloud, a region, a VPC and a subnet. */
export const FLOWCHART_MAX_GROUP_DEPTH = 4;
export const FLOWCHART_MAX_LANES = 8;
export const FLOWCHART_MAX_ISSUES = 20;

export const FlowchartValidationIssueCodeSchema = Schema.Literals([
	"duplicate_node_id",
	"duplicate_edge_id",
	"missing_edge_source",
	"missing_edge_target",
	"self_loop",
	"missing_start",
	"multiple_starts",
	"missing_end",
	"start_has_incoming",
	"end_has_outgoing",
	"unreachable_node",
	"missing_outgoing_edge",
	"underbranched_decision",
	"unlabeled_decision_branch",
	"duplicate_decision_branch_label",
	"nonterminating_node",
	"flowchart_too_large",
	"duplicate_group_id",
	"unknown_node_group",
	"empty_group",
	"unknown_group_parent",
	"group_cycle",
	"shaped_decision",
	"duplicate_lane_id",
	"unknown_node_lane",
	"lanes_with_groups",
	"invalid_id",
	"duplicate_edge",
	"isolated_node",
	"unknown_member",
	"overlapping_containers",
	"node_without_lane",
	"flowchart_too_small",
]);

const FlowchartValidationIssueRef = Schema.Struct({
	kind: Schema.Literals(["diagram", "node", "edge", "group", "lane"]),
	id: Schema.optional(Schema.NonEmptyString),
	path: Schema.optional(Schema.NonEmptyString),
}).annotate({ identifier: "FlowchartValidationIssueRef" });

interface FlowchartValidationIssueRef extends Schema.Schema.Type<
	typeof FlowchartValidationIssueRef
> {}

export const FlowchartValidationIssue = Schema.Struct({
	code: FlowchartValidationIssueCodeSchema,
	ref: Schema.optional(FlowchartValidationIssueRef),
	message: Schema.NonEmptyString,
	hint: Schema.NonEmptyString,
}).annotate({ identifier: "FlowchartValidationIssue" });

export interface FlowchartValidationIssue extends Schema.Schema.Type<
	typeof FlowchartValidationIssue
> {}

const FlowchartNodeKindSchema = Schema.Literals(["start", "process", "decision", "end"]);

export const FlowchartNode = Schema.Struct({
	id: NonEmptyString,
	label: NonEmptyString,
	/** The id of the declared group this node belongs to. */
	group: Schema.optional(NonEmptyString),
	/** The id of the declared lane this node sits in. */
	lane: Schema.optional(NonEmptyString),
	shape: Schema.optional(FlowchartNodeShapeSchema),
	icon: Schema.optional(DiagramIconRef),
	/** A palette color the node draws in, its stroke over a pale tint. */
	color: Schema.optional(FlowchartNodeColorSchema),
	metadata: withDefault(Metadata, {}),
	description: Schema.optional(NonEmptyString),
	kind: FlowchartNodeKindSchema,
}).annotate({ identifier: "FlowchartNode" });

export interface FlowchartNode extends Schema.Schema.Type<typeof FlowchartNode> {}

export const FlowchartEdge = Schema.Struct({
	id: NonEmptyString,
	source: NonEmptyString,
	target: NonEmptyString,
	label: Schema.optional(NonEmptyString),
	metadata: withDefault(Metadata, {}),
}).annotate({ identifier: "FlowchartEdge" });

export interface FlowchartEdge extends Schema.Schema.Type<typeof FlowchartEdge> {}

export const FlowchartDiagram = Schema.Struct({
	id: NonEmptyString,
	title: NonEmptyString,
	groups: Schema.optional(Schema.Array(FlowchartGroup).pipe(Schema.mutable)),
	lanes: Schema.optional(Schema.Array(FlowchartLane).pipe(Schema.mutable)),
	layout: withDefault(FlowchartLayout, {
		direction: "LR",
		edgeRouting: "orthogonal",
	}),
	style: withDefault(DiagramStyle, SKETCHI_DIAGRAM_STYLE),
	metadata: withDefault(Metadata, {}),
	type: Schema.Literal(flowchartDiagramType),
	nodes: Schema.Array(FlowchartNode).pipe(Schema.mutable).check(Schema.isMinLength(2)),
	edges: Schema.Array(FlowchartEdge).pipe(Schema.mutable).check(Schema.isMinLength(1)),
}).annotate({ identifier: "FlowchartDiagram" });

export interface FlowchartDiagram extends Schema.Schema.Type<typeof FlowchartDiagram> {}

export type FlowchartNodeKind = typeof FlowchartNodeKindSchema.Type;

/** Counts and domain nouns shown by generation consumers. */
export function counts(diagram: FlowchartDiagram) {
	return { nodeCount: diagram.nodes.length, edgeCount: diagram.edges.length };
}
