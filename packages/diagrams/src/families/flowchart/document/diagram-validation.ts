import { Schema, Array as Arr, Option, Result } from "effect";
import {
	checkComponents,
	diagramGroupMembership,
	GROUP_AND_ITS_PART_HINT,
	groupAndItsPart,
	type GroupMembership,
} from "./component-checks";
import { marksDecision } from "./node-kinds";
import {
	FLOWCHART_MAX_EDGES,
	FLOWCHART_MAX_GROUP_DEPTH,
	FLOWCHART_MAX_GROUPS,
	FLOWCHART_MAX_ISSUES,
	FLOWCHART_MAX_LANES,
	FLOWCHART_MAX_NODES,
	FlowchartDiagram,
	FlowchartValidationIssue,
	type FlowchartEdge,
	type FlowchartNode,
} from "./diagram-schemas";

interface FlowEdges {
	readonly incoming: ReadonlyMap<string, readonly FlowchartEdge[]>;
	readonly outgoing: ReadonlyMap<string, readonly FlowchartEdge[]>;
	readonly starts: readonly FlowchartNode[];
	readonly ends: readonly FlowchartNode[];
}

function edgeBuckets(edges: readonly FlowchartEdge[]) {
	const incoming = new Map<string, FlowchartEdge[]>();
	const outgoing = new Map<string, FlowchartEdge[]>();

	for (const edge of edges) {
		incoming.set(edge.target, [...(incoming.get(edge.target) ?? []), edge]);
		outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), edge]);
	}

	return { incoming, outgoing };
}

function duplicateValues(values: readonly string[]): string[] {
	const seen = new Set<string>();
	const duplicates = new Set<string>();
	for (const value of values) {
		if (seen.has(value)) {
			duplicates.add(value);
		} else {
			seen.add(value);
		}
	}
	return [...duplicates];
}

function checkDecisionBranches(
	node: FlowchartNode,
	outgoingEdges: readonly FlowchartEdge[],
	issues: FlowchartValidationIssue[],
): void {
	if (outgoingEdges.length < 2) {
		issues.push({
			code: "underbranched_decision",
			ref: { kind: "node", id: node.id },
			message: `Decision node "${node.id}" must have at least two outgoing branches.`,
			hint: "Add at least two outgoing edges for the decision outcomes.",
		});
	}

	const labels = outgoingEdges.map((edge) => edge.label?.trim() ?? "");
	for (const edge of outgoingEdges.filter((edge) => !edge.label?.trim())) {
		issues.push({
			code: "unlabeled_decision_branch",
			ref: { kind: "edge", id: edge.id, path: "edges.label" },
			message: `Decision node "${node.id}" has an outgoing branch without a label.`,
			hint: 'Add a short branch label such as "yes", "no", "approved", or "rejected".',
		});
	}

	for (const label of duplicateValues(
		labels.filter((value) => value.length > 0).map((value) => value.toLowerCase()),
	)) {
		issues.push({
			code: "duplicate_decision_branch_label",
			ref: { kind: "node", id: node.id },
			message: `Decision node "${node.id}" repeats branch label "${label}".`,
			hint: "Make every outgoing branch label from the same decision unique.",
		});
	}
}

function reachableFrom(
	initialNodeIds: readonly string[],
	adjacency: ReadonlyMap<string, readonly FlowchartEdge[]>,
	nextNodeId: (edge: FlowchartEdge) => string,
): Set<string> {
	const reached = new Set<string>();
	const queue = [...initialNodeIds];
	for (let index = 0; index < queue.length; index += 1) {
		const current = queue[index];
		if (current === undefined || reached.has(current)) {
			continue;
		}
		reached.add(current);
		for (const edge of adjacency.get(current) ?? []) {
			queue.push(nextNodeId(edge));
		}
	}
	return reached;
}

function checkSize(diagram: FlowchartDiagram, issues: FlowchartValidationIssue[]): void {
	if (diagram.nodes.length > FLOWCHART_MAX_NODES) {
		issues.push({
			code: "flowchart_too_large",
			ref: { kind: "diagram", id: diagram.id, path: "nodes" },
			message: `Flowchart has ${diagram.nodes.length} nodes; the supported maximum is ${FLOWCHART_MAX_NODES}.`,
			hint: "Split the workflow or combine lower-signal steps.",
		});
	}
	if (diagram.edges.length > FLOWCHART_MAX_EDGES) {
		issues.push({
			code: "flowchart_too_large",
			ref: { kind: "diagram", id: diagram.id, path: "edges" },
			message: `Flowchart has ${diagram.edges.length} edges; the supported maximum is ${FLOWCHART_MAX_EDGES}.`,
			hint: "Split the workflow or remove lower-signal connections.",
		});
	}
}

function checkGroups(diagram: FlowchartDiagram, issues: FlowchartValidationIssue[]): void {
	const groups = diagram.groups ?? [];
	if (groups.length > FLOWCHART_MAX_GROUPS) {
		issues.push({
			code: "flowchart_too_large",
			ref: { kind: "diagram", id: diagram.id, path: "groups" },
			message: `Flowchart has ${groups.length} groups; the supported maximum is ${FLOWCHART_MAX_GROUPS}.`,
			hint: "Merge related groups or leave minor steps ungrouped.",
		});
	}
	for (const groupId of duplicateValues(groups.map((group) => group.id))) {
		issues.push({
			code: "duplicate_group_id",
			ref: { kind: "group", id: groupId, path: "groups" },
			message: `Group id "${groupId}" is used more than once.`,
			hint: "Give every group a stable unique id.",
		});
	}
	const groupIds = new Set(groups.map((group) => group.id));
	for (const node of diagram.nodes) {
		if (node.group !== undefined && !groupIds.has(node.group)) {
			issues.push({
				code: "unknown_node_group",
				ref: { kind: "node", id: node.id, path: "nodes.group" },
				message: `Node "${node.id}" references undeclared group "${node.group}".`,
				hint:
					groupIds.size > 0
						? `Set group to a declared group id (${[...groupIds].map((id) => `"${id}"`).join(", ")}) or declare "${node.group}" in groups.`
						: `Declare "${node.group}" in groups as { id, label }, or remove the node's group.`,
			});
		}
	}
	checkGroupNesting(diagram, issues);
	const memberGroups = new Set([
		...diagram.nodes.map((node) => node.group),
		...groups.map((group) => group.parent),
	]);
	for (const group of groups.filter((group) => !memberGroups.has(group.id))) {
		issues.push({
			code: "empty_group",
			ref: { kind: "group", id: group.id, path: "groups" },
			message: `Group "${group.id}" has no nodes.`,
			hint: "Set group on the nodes it holds, or remove the group.",
		});
	}
}

function checkGroupNesting(diagram: FlowchartDiagram, issues: FlowchartValidationIssue[]): void {
	const groups = diagram.groups ?? [];
	const groupIds = new Set(groups.map((group) => group.id));
	const parentOf = new Map(
		groups.flatMap((group) =>
			group.parent !== undefined && groupIds.has(group.parent)
				? [[group.id, group.parent] as const]
				: [],
		),
	);
	let deepest = 0;
	for (const group of groups) {
		if (group.parent !== undefined && !groupIds.has(group.parent)) {
			issues.push({
				code: "unknown_group_parent",
				ref: { kind: "group", id: group.id, path: "groups.parent" },
				message: `Group "${group.id}" references undeclared parent group "${group.parent}".`,
				hint: `Set parent to the id of the declared group that encloses it (${[...groupIds].map((id) => `"${id}"`).join(", ")}), or remove parent.`,
			});
			continue;
		}
		const chain = [group.id];
		let looped = false;
		for (let ancestor = parentOf.get(group.id); ancestor !== undefined;) {
			if (chain.includes(ancestor)) {
				looped = true;
				// A group under a loop is not in it; only the groups in the loop are named.
				if (ancestor === group.id)
					issues.push({
						code: "group_cycle",
						ref: { kind: "group", id: group.id, path: "groups.parent" },
						message: `Group "${group.id}" is nested inside itself through ${[...chain, ancestor].map((id) => `"${id}"`).join(" in ")}.`,
						hint: "Set each group's parent to the group that encloses it; the outermost group has no parent.",
					});
				break;
			}
			chain.push(ancestor);
			ancestor = parentOf.get(ancestor);
		}
		if (!looped) deepest = Math.max(deepest, chain.length);
	}
	if (deepest > FLOWCHART_MAX_GROUP_DEPTH) {
		issues.push({
			code: "flowchart_too_large",
			ref: { kind: "diagram", id: diagram.id, path: "groups.parent" },
			message: `Groups nest ${deepest} deep; the supported maximum is ${FLOWCHART_MAX_GROUP_DEPTH}.`,
			hint: "Drop an intermediate zone, or merge a zone into its parent.",
		});
	}
}

function checkShapedDecisions(diagram: FlowchartDiagram, issues: FlowchartValidationIssue[]): void {
	for (const node of diagram.nodes) {
		if (node.kind === "decision" && node.shape !== undefined) {
			issues.push({
				code: "shaped_decision",
				ref: { kind: "node", id: node.id, path: "nodes.shape" },
				message: `Decision node "${node.id}" cannot draw as a ${node.shape}.`,
				hint: "Remove shape from the decision; a decision always draws as a diamond.",
			});
		}
	}
}

function checkLanes(diagram: FlowchartDiagram, issues: FlowchartValidationIssue[]): void {
	const lanes = diagram.lanes ?? [];
	if (lanes.length === 0) {
		for (const node of diagram.nodes) {
			if (node.lane === undefined) continue;
			issues.push({
				code: "unknown_node_lane",
				ref: { kind: "node", id: node.id, path: "nodes.lane" },
				message: `Node "${node.id}" references undeclared lane "${node.lane}".`,
				hint: `Declare "${node.lane}" in lanes as { id, label }, or remove the node's lane.`,
			});
		}
		return;
	}
	if (lanes.length > FLOWCHART_MAX_LANES) {
		issues.push({
			code: "flowchart_too_large",
			ref: { kind: "diagram", id: diagram.id, path: "lanes" },
			message: `Flowchart has ${lanes.length} lanes; the supported maximum is ${FLOWCHART_MAX_LANES}.`,
			hint: "Merge related actors into one lane.",
		});
	}
	if ((diagram.groups ?? []).length > 0) {
		issues.push({
			code: "lanes_with_groups",
			ref: { kind: "diagram", id: diagram.id, path: "groups" },
			message: "A flowchart with lanes cannot also declare groups.",
			hint: "Keep lanes for the actors and remove groups and every node's group.",
		});
	}
	for (const laneId of duplicateValues(lanes.map((lane) => lane.id))) {
		issues.push({
			code: "duplicate_lane_id",
			ref: { kind: "lane", id: laneId, path: "lanes" },
			message: `Lane id "${laneId}" is used more than once.`,
			hint: "Give every lane a stable unique id.",
		});
	}
	const laneIds = new Set(lanes.map((lane) => lane.id));
	const declared = [...laneIds].map((id) => `"${id}"`).join(", ");
	for (const node of diagram.nodes) {
		if (node.lane !== undefined && laneIds.has(node.lane)) continue;
		issues.push({
			code: "unknown_node_lane",
			ref: { kind: "node", id: node.id, path: "nodes.lane" },
			message:
				node.lane === undefined
					? `Node "${node.id}" has no lane.`
					: `Node "${node.id}" references undeclared lane "${node.lane}".`,
			hint:
				node.lane === undefined
					? `Set lane to the declared lane id (${declared}) of the actor that does this step.`
					: `Set lane to a declared lane id (${declared}) or declare "${node.lane}" in lanes.`,
		});
	}
}

function checkDuplicateIds(diagram: FlowchartDiagram, issues: FlowchartValidationIssue[]): void {
	for (const nodeId of duplicateValues(diagram.nodes.map((node) => node.id))) {
		issues.push({
			code: "duplicate_node_id",
			ref: { kind: "node", id: nodeId, path: "nodes" },
			message: `Node id "${nodeId}" is used more than once.`,
			hint: "Give every node a stable unique id.",
		});
	}
	for (const edgeId of duplicateValues(diagram.edges.map((edge) => edge.id))) {
		issues.push({
			code: "duplicate_edge_id",
			ref: { kind: "edge", id: edgeId, path: "edges" },
			message: `Edge id "${edgeId}" is used more than once.`,
			hint: "Give every edge a stable unique id.",
		});
	}
}

function checkEdgeEnds(
	diagram: FlowchartDiagram,
	membership: GroupMembership,
	issues: FlowchartValidationIssue[],
): void {
	const nodeIds = new Set(diagram.nodes.map((node) => node.id));
	const groupEnds = diagram.depicts === "components" ? (diagram.groups ?? []) : [];
	const known = new Set([...nodeIds, ...groupEnds.map((group) => group.id)]);
	const noun = groupEnds.length > 0 ? "node or group" : "node";
	for (const edge of diagram.edges) {
		if (!known.has(edge.source)) {
			issues.push({
				code: "missing_edge_source",
				ref: { kind: "edge", id: edge.id, path: "edges.source" },
				message: `Edge "${edge.id}" references missing source ${noun} "${edge.source}".`,
				hint: `Set edge.source to one of the diagram ${noun} ids.`,
			});
		}
		if (!known.has(edge.target)) {
			issues.push({
				code: "missing_edge_target",
				ref: { kind: "edge", id: edge.id, path: "edges.target" },
				message: `Edge "${edge.id}" references missing target ${noun} "${edge.target}".`,
				hint: `Set edge.target to one of the diagram ${noun} ids.`,
			});
		}
		if (edge.source === edge.target) {
			issues.push({
				code: "self_loop",
				ref: { kind: "edge", id: edge.id },
				message: `Edge "${edge.id}" connects node "${edge.source}" to itself.`,
				hint: "Connect the edge to a different target node.",
			});
		}
		const nested =
			known.has(edge.source) && known.has(edge.target)
				? groupAndItsPart(edge, nodeIds, membership)
				: undefined;
		if (nested) {
			issues.push({
				code: "self_loop",
				ref: { kind: "edge", id: edge.id },
				message: `Edge "${edge.id}" connects group "${nested[0]}" to "${nested[1]}", which is inside it.`,
				hint: GROUP_AND_ITS_PART_HINT,
			});
		}
	}
}

function checkStartAndEnds(
	diagram: FlowchartDiagram,
	flow: FlowEdges,
	issues: FlowchartValidationIssue[],
): void {
	if (flow.starts.length === 0) {
		issues.push({
			code: "missing_start",
			ref: { kind: "diagram", id: diagram.id, path: "nodes" },
			message: "Flowchart must contain exactly one start node.",
			hint: 'Mark the first node in the flow with kind: "start".',
		});
	} else if (flow.starts.length > 1) {
		issues.push({
			code: "multiple_starts",
			ref: { kind: "diagram", id: diagram.id, path: "nodes" },
			message: `Flowchart has ${flow.starts.length} start nodes.`,
			hint: "Keep one start node and change the others to process, decision, or end.",
		});
	}
	if (flow.ends.length === 0) {
		issues.push({
			code: "missing_end",
			ref: { kind: "diagram", id: diagram.id, path: "nodes" },
			message: "Flowchart must contain at least one end node.",
			hint: 'Add an end node or mark terminal outcomes with kind: "end".',
		});
	}
}

function checkNodeEdges(
	diagram: FlowchartDiagram,
	flow: FlowEdges,
	issues: FlowchartValidationIssue[],
): void {
	for (const node of diagram.nodes) {
		const incomingEdges = flow.incoming.get(node.id) ?? [];
		const outgoingEdges = flow.outgoing.get(node.id) ?? [];
		if (node.kind === "start" && incomingEdges.length > 0) {
			issues.push({
				code: "start_has_incoming",
				ref: { kind: "node", id: node.id },
				message: `Start node "${node.id}" cannot have incoming edges.`,
				hint: "Route the start node only to later nodes.",
			});
		}
		if (node.kind === "end" && outgoingEdges.length > 0) {
			issues.push({
				code: "end_has_outgoing",
				ref: { kind: "node", id: node.id },
				message: `End node "${node.id}" cannot have outgoing edges.`,
				hint: "End nodes must be terminal outcomes.",
			});
		}
		if (node.kind !== "end" && outgoingEdges.length === 0) {
			issues.push({
				code: "missing_outgoing_edge",
				ref: { kind: "node", id: node.id },
				message: `Node "${node.id}" must have at least one outgoing edge.`,
				hint: 'Connect it to the next step, or mark it as kind: "end".',
			});
		}
		if (node.kind === "decision") {
			checkDecisionBranches(node, outgoingEdges, issues);
		}
	}
}

function checkReachability(
	diagram: FlowchartDiagram,
	flow: FlowEdges,
	issues: FlowchartValidationIssue[],
): void {
	const start = flow.starts.length === 1 ? flow.starts[0] : undefined;
	if (!start) return;
	const reachable = reachableFrom([start.id], flow.outgoing, (edge) => edge.target);
	for (const node of diagram.nodes) {
		if (!reachable.has(node.id)) {
			issues.push({
				code: "unreachable_node",
				ref: { kind: "node", id: node.id },
				message: `Node "${node.id}" is not reachable from the start node.`,
				hint: "Connect every node to the flow that begins at the single start node.",
			});
		}
	}

	if (flow.ends.length === 0) return;
	const reachesEnd = reachableFrom(
		flow.ends.map((node) => node.id),
		flow.incoming,
		(edge) => edge.source,
	);
	for (const node of diagram.nodes) {
		if (
			reachable.has(node.id) &&
			!reachesEnd.has(node.id) &&
			(flow.outgoing.get(node.id)?.length ?? 0) > 0
		) {
			issues.push({
				code: "nonterminating_node",
				ref: { kind: "node", id: node.id },
				message: `Node "${node.id}" cannot reach an end node.`,
				hint: "Add an eventual exit from this path to an end node; retry loops are valid when they retain an exit.",
			});
		}
	}
}

function getFlowchartValidationIssues(diagram: FlowchartDiagram): FlowchartValidationIssue[] {
	const issues: FlowchartValidationIssue[] = [];
	const flow: FlowEdges = {
		...edgeBuckets(diagram.edges),
		starts: diagram.nodes.filter((node) => node.kind === "start"),
		ends: diagram.nodes.filter((node) => node.kind === "end"),
	};
	checkSize(diagram, issues);
	checkGroups(diagram, issues);
	checkShapedDecisions(diagram, issues);
	checkLanes(diagram, issues);
	checkDuplicateIds(diagram, issues);
	const membership = diagramGroupMembership(diagram);
	checkEdgeEnds(diagram, membership, issues);
	if (diagram.depicts === "components") {
		const components = diagram.nodes.map((node) => ({
			id: node.id,
			role: node.kind === "process" && marksDecision(node) ? "decision" : node.kind,
		}));
		checkComponents(components, diagram.edges, membership, issues);
	} else {
		checkStartAndEnds(diagram, flow, issues);
		checkNodeEdges(diagram, flow, issues);
		checkReachability(diagram, flow, issues);
	}
	return issues.slice(0, FLOWCHART_MAX_ISSUES);
}

export class FlowchartValidationError extends Schema.TaggedError<
	FlowchartValidationError,
	{ readonly brand: unique symbol }
>()("FlowchartValidationError", {
	message: Schema.String,
	issues: Schema.Array(FlowchartValidationIssue),
}) {
	static fromIssues(issues: readonly FlowchartValidationIssue[]): FlowchartValidationError {
		return FlowchartValidationError.make({
			issues,
			message: Option.match(Arr.head(issues), {
				onNone: () => "Flowchart failed semantic validation.",
				onSome: (issue) => issue.message,
			}),
		});
	}
}

export function validateFlowchartDiagram(
	diagram: FlowchartDiagram,
): Result.Result<FlowchartDiagram, FlowchartValidationError> {
	const issues = getFlowchartValidationIssues(diagram);
	return issues.length > 0
		? Result.fail(FlowchartValidationError.fromIssues(issues))
		: Result.succeed(diagram);
}

export function parseFlowchartDiagram(
	input: unknown,
): Result.Result<FlowchartDiagram, Schema.SchemaError | FlowchartValidationError> {
	return Result.flatMap(
		Schema.decodeUnknownResult(FlowchartDiagram, { errors: "all" })(input),
		validateFlowchartDiagram,
	);
}
