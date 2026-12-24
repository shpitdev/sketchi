import { SKETCHI_DIAGRAM_STYLE } from "@sketchi/drawing";
import {
	checkComponents,
	GROUP_AND_ITS_PART_HINT,
	groupAndItsPart,
	type GroupMembership,
} from "./component-checks";
import { containment } from "./containment";
import {
	FLOWCHART_MAX_EDGES,
	FLOWCHART_MAX_ISSUES,
	FLOWCHART_MAX_NODES,
	type FlowchartDiagram,
	type FlowchartNodeKind,
	type FlowchartValidationIssue,
} from "./diagram-schemas";
import { FLOWCHART_ID_PATTERN, flowchartDocumentId } from "./document-ids";
import {
	flowchartNodeDetails,
	flowchartNodeLabel,
	type FlowchartDocument,
	type FlowchartDocumentNode,
} from "./document-schemas";
import {
	flowchartDocumentPairCount,
	flowchartDocumentPairs,
	flowchartEdgeId,
	type FlowchartDocumentPair,
} from "./edge-pairs";
import { checkFlow } from "./flow-checks";
import { impliedFlowchartNodeShape } from "./implied-shapes";
import { deriveFlowchartKinds, marksDecision } from "./node-kinds";
import { normalizeFlowchartSpec } from "./normalize-spec";
import { flowchartArrowEnds, resolveFlowchartReferences, unknownArrowEnd } from "./references";

export type FlowchartDocumentBuild =
	| { readonly ok: true; readonly diagram: FlowchartDiagram; readonly notes: readonly string[] }
	| { readonly ok: false; readonly issues: readonly FlowchartValidationIssue[] };

export interface FlowchartDocumentBuildOptions {
	readonly nodeIcons?: ReadonlyMap<string, string>;
	readonly groupIcons?: ReadonlyMap<string, string>;
}

function checkIds(
	nodeIds: readonly string[],
	groupIds: ReadonlySet<string>,
	laneIds: ReadonlySet<string>,
	issues: FlowchartValidationIssue[],
): void {
	for (const [kind, ids] of [
		["node", nodeIds],
		["group", [...groupIds]],
		["lane", [...laneIds]],
	] as const) {
		for (const id of ids) {
			if (FLOWCHART_ID_PATTERN.test(id)) continue;
			issues.push({
				code: "invalid_id",
				ref: { kind, id, path: `${kind === "node" ? "nodes" : `${kind}s`}.${id}` },
				message: `The ${kind} id "${id}" must start with a letter and use only letters, digits, "_" or "-".`,
				hint: `Rename "${id}", for example to "${kind}-${id.replace(/[^\w-]+/gu, "-")}".`,
			});
		}
	}
	for (const id of nodeIds) {
		if (groupIds.has(id) || laneIds.has(id)) {
			issues.push({
				code: "duplicate_node_id",
				ref: { kind: "node", id, path: `nodes.${id}` },
				message: `"${id}" names both a node and a ${groupIds.has(id) ? "group" : "lane"}.`,
				hint: "Give every node, group and lane its own id.",
			});
		}
	}
}

function checkNodeCount(nodeCount: number, issues: FlowchartValidationIssue[]): void {
	if (nodeCount < 2) {
		issues.push({
			code: "flowchart_too_small",
			ref: { kind: "diagram", path: "nodes" },
			message: `A flowchart needs at least two nodes; this one has ${nodeCount}.`,
			hint: "Add the steps the flow passes through.",
		});
	}
	if (nodeCount > FLOWCHART_MAX_NODES) {
		issues.push({
			code: "flowchart_too_large",
			ref: { kind: "diagram", path: "nodes" },
			message: `Flowchart has ${nodeCount} nodes; the supported maximum is ${FLOWCHART_MAX_NODES}.`,
			hint: "Split the workflow or combine lower-signal steps.",
		});
	}
}

function validPairs(
	document: FlowchartDocument,
	membership: GroupMembership,
	issues: FlowchartValidationIssue[],
): FlowchartDocumentPair[] {
	const nodeIds = new Set(Object.keys(document.nodes));
	const known = new Set(flowchartArrowEnds(document).map(([id]) => id));
	const valid: FlowchartDocumentPair[] = [];
	const seen = new Map<string, number>();
	for (const pair of flowchartDocumentPairs(document.edges)) {
		const id = flowchartEdgeId(pair.source, pair.target);
		const ends = [
			[pair.source, 0, "missing_edge_source"],
			[pair.target, 1, "missing_edge_target"],
		] as const;
		let ok = true;
		for (const [end, side, code] of ends) {
			if (known.has(end)) continue;
			ok = false;
			const { problem, hint } = unknownArrowEnd(end, document);
			issues.push({
				code,
				ref: { kind: "edge", id, path: `edges[${pair.edgeIndex}][${side}]` },
				message: `edges[${pair.edgeIndex}] ${problem}`,
				hint,
			});
		}
		if (pair.source === pair.target) {
			ok = false;
			issues.push({
				code: "self_loop",
				ref: { kind: "edge", id, path: `edges[${pair.edgeIndex}]` },
				message: `edges[${pair.edgeIndex}] connects "${pair.source}" to itself.`,
				hint: "A repeated step returns to an earlier step instead.",
			});
		}
		const nested = ok ? groupAndItsPart(pair, nodeIds, membership) : undefined;
		if (nested) {
			ok = false;
			issues.push({
				code: "self_loop",
				ref: { kind: "edge", id, path: `edges[${pair.edgeIndex}]` },
				message: `edges[${pair.edgeIndex}] connects group "${nested[0]}" to "${nested[1]}", which is inside it.`,
				hint: GROUP_AND_ITS_PART_HINT,
			});
		}
		const first = seen.get(id);
		if (first !== undefined) {
			ok = false;
			issues.push({
				code: "duplicate_edge",
				ref: { kind: "edge", id, path: `edges[${pair.edgeIndex}]` },
				message: `edges[${pair.edgeIndex}] repeats ${pair.source} → ${pair.target} from edges[${first}].`,
				hint: "Keep one edge between two nodes; put both words in its label if needed.",
			});
		}
		if (ok) {
			seen.set(id, pair.edgeIndex);
			valid.push(pair);
		}
	}
	if (valid.length === 0 && issues.length === 0) {
		issues.push({
			code: "flowchart_too_small",
			ref: { kind: "diagram", path: "edges" },
			message: "A flowchart needs at least one edge.",
			hint: "Connect the nodes in the order the flow takes.",
		});
	}
	return valid;
}

function diagramNode(
	id: string,
	value: FlowchartDocumentNode,
	kinds: ReadonlyMap<string, FlowchartNodeKind>,
	contained: ReturnType<typeof containment>,
	options: FlowchartDocumentBuildOptions,
): FlowchartDiagram["nodes"][number] {
	const node = flowchartNodeDetails(value);
	const group = contained.nodeGroup.get(id);
	const lane = contained.nodeLane.get(id);
	const icon = options.nodeIcons?.get(id);
	const kind = kinds.get(id) ?? "process";
	const requestedShape =
		node.requestedShape ??
		(node.shape === "diamond" && kind !== "decision" ? "diamond" : undefined);
	const shape =
		node.shape === undefined && requestedShape === undefined && kind !== "decision"
			? impliedFlowchartNodeShape(node.label)
			: node.shape;
	return {
		id,
		label: node.label,
		kind,
		...(node.note ? { description: node.note } : {}),
		...(shape && shape !== "diamond" ? { shape } : {}),
		...(requestedShape ? { requestedShape } : {}),
		...(icon ? { icon: { slug: icon } } : {}),
		...(node.color ? { color: node.color } : {}),
		...(group ? { group } : {}),
		...(lane ? { lane } : {}),
		...(node.position ? { position: node.position } : {}),
		metadata: {},
	};
}

function diagramOf(
	document: FlowchartDocument,
	valid: readonly FlowchartDocumentPair[],
	kinds: ReadonlyMap<string, FlowchartNodeKind>,
	contained: ReturnType<typeof containment>,
	options: FlowchartDocumentBuildOptions,
): FlowchartDiagram {
	const groups = Object.entries(document.groups ?? {});
	const lanes = Object.entries(document.lanes ?? {});
	return {
		id: flowchartDocumentId(document),
		title: document.title,
		...(document.depicts ? { depicts: document.depicts } : {}),
		type: "flowchart",
		nodes: Object.entries(document.nodes).map(([id, value]) =>
			diagramNode(id, value, kinds, contained, options),
		),
		edges: valid.map((pair) => ({
			id: flowchartEdgeId(pair.source, pair.target),
			source: pair.source,
			target: pair.target,
			...(pair.label ? { label: pair.label } : {}),
			metadata: {},
		})),
		...(groups.length > 0
			? {
					groups: groups.map(([id, group]) => {
						const parent = contained.groupParent.get(id);
						const icon = options.groupIcons?.get(id);
						return {
							id,
							label: group.label,
							...(parent ? { parent } : {}),
							...(group.kind ? { kind: group.kind } : {}),
							...(icon ? { icon: { slug: icon } } : {}),
						};
					}),
				}
			: {}),
		...(lanes.length > 0 ? { lanes: lanes.map(([id, label]) => ({ id, label })) } : {}),
		layout: {
			direction: document.direction ?? "TB",
			edgeRouting: document.curved === true ? "curved" : "orthogonal",
		},
		style: { ...SKETCHI_DIAGRAM_STYLE },
		metadata: document.logos ? { logos: document.logos === "exact" ? "exact" : "native" } : {},
	};
}

export function flowchartDiagramFromDocument(
	input: FlowchartDocument,
	options: FlowchartDocumentBuildOptions = {},
): FlowchartDocumentBuild {
	const { document, notes } = resolveFlowchartReferences(input);
	const issues: FlowchartValidationIssue[] = [];
	const nodeEntries = Object.entries(document.nodes);
	const nodeIds = nodeEntries.map(([id]) => id);
	checkIds(
		nodeIds,
		new Set(Object.keys(document.groups ?? {})),
		new Set(Object.keys(document.lanes ?? {})),
		issues,
	);
	checkNodeCount(nodeEntries.length, issues);

	// List ends multiply, so a short request can name a vast number of edges: count them
	const pairCount = flowchartDocumentPairCount(document.edges);
	if (pairCount > FLOWCHART_MAX_EDGES) {
		issues.push({
			code: "flowchart_too_large",
			ref: { kind: "diagram", path: "edges" },
			message: `Flowchart draws ${pairCount} edges; the supported maximum is ${FLOWCHART_MAX_EDGES}.`,
			hint: "Split the workflow or remove lower-signal connections.",
		});
		return { ok: false, issues: issues.slice(0, FLOWCHART_MAX_ISSUES) };
	}
	const containmentIssues: FlowchartValidationIssue[] = [];
	const contained = containment(document, nodeIds, containmentIssues);
	const valid = validPairs(document, contained, issues);
	issues.push(...containmentIssues);

	const labeled = nodeEntries.map(([id, node]) => ({
		id,
		label: flowchartNodeLabel(node),
		diamond: flowchartNodeDetails(node).shape === "diamond",
	}));
	const components = document.depicts === "components";
	const kinds = components
		? new Map(
				labeled.map((node) => [node.id, marksDecision(node) ? "decision" : "process"] as const),
			)
		: deriveFlowchartKinds(labeled, valid);
	if (components)
		checkComponents(
			[...kinds].map(([id, role]) => ({ id, role })),
			valid,
			contained,
			issues,
		);
	else checkFlow(labeled, valid, kinds, issues);

	if (issues.length > 0) return { ok: false, issues: issues.slice(0, FLOWCHART_MAX_ISSUES) };
	return { ok: true, diagram: diagramOf(document, valid, kinds, contained, options), notes };
}

export function flowchartDiagramFromSpec(spec: FlowchartDocument): FlowchartDiagram {
	const result = normalizeFlowchartSpec(spec);
	if (!result.ok) throw new Error(result.issues.map((issue) => issue.message).join("\n"));
	const normalized = result.spec;
	const nodeIcons = new Map(
		Object.entries(normalized.nodes).flatMap(([id, node]) =>
			typeof node !== "string" && typeof node.icon === "string"
				? [[id, node.icon.toLowerCase()] as const]
				: [],
		),
	);
	const built = flowchartDiagramFromDocument(normalized, { nodeIcons });
	if (!built.ok) throw new Error(built.issues.map((issue) => issue.message).join("\n"));
	return built.diagram;
}
