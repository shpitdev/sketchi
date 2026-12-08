import {
	type CoverageIssue,
	holds,
	keepsLabels,
	keepsLinks,
	linkLabel,
	normalized,
	stems,
} from "../../request-coverage";
import type { FlowchartDiagram, FlowchartNode } from "../document/diagram-schemas";
import type { FlowchartCoverageCode } from "./coverage-codes";
import { checkContainment, checkNamedZones } from "./containment-checks";
import { checkConnections } from "./order-checks";
import { nodeMatcher } from "./request-phrases";
import {
	borrowedSteps,
	checkBorrowedSteps,
	checkFoldedChecks,
	checkReturnSteps,
	checkSplitSteps,
} from "./step-checks";

function flowchartIssues(
	request: string,
	diagram: FlowchartDiagram,
): CoverageIssue<FlowchartCoverageCode>[] {
	const { nodes, edges } = diagram;
	const match = nodeMatcher(nodes);
	const issues: CoverageIssue<FlowchartCoverageCode>[] = [];
	checkConnections(request, nodes, edges, match, issues);
	checkReturnSteps(request, nodes, edges, issues);
	checkFoldedChecks(request, nodes, edges, issues);
	checkBorrowedSteps(request, nodes, edges, match, issues);
	checkSplitSteps(request, nodes, edges, issues);
	checkNamedZones(request, diagram, match, issues);
	checkContainment(request, nodes, diagram.groups ?? [], match, issues);
	return issues;
}

/** Flowchart issues whose fix moves edges rather than only adding to the diagram. */
const REROUTING_CODES: ReadonlySet<FlowchartCoverageCode> = new Set([
	"flowchart_connection_missing",
	"flowchart_return_step_missing",
	"flowchart_check_step_missing",
]);

const nodeLabel = (node: FlowchartNode) => normalized(node.label);

function edgeLinks(
	nodes: readonly FlowchartNode[],
	edges: readonly { readonly source: string; readonly target: string }[],
): string[] {
	const names = new Map(nodes.map((node) => [node.id, nodeLabel(node)]));
	return edges.map((edge) => linkLabel(names, edge.source, edge.target));
}

/**
 * Whether a repair keeps every step the request names and every edge. A missing arrow, return
 * step or check may need an edge moved; the steps the request names stay either way. A borrowed
 * step loses only the arrows that borrow it, and a split step's dead-end copy merges into the
 * step by label.
 */
function keepsFlowchartStructure(
	request: string,
	original: FlowchartDiagram,
	repaired: FlowchartDiagram,
): boolean {
	const requested = new Set(stems(request));
	const named = (node: FlowchartNode) => {
		const wanted = stems(nodeLabel(node));
		return (
			wanted.length > 0 &&
			wanted.filter((word) => holds(requested, word)).length / wanted.length >= 0.75
		);
	};
	const rerouted = flowchartIssues(request, original).some((issue) =>
		REROUTING_CODES.has(issue.code),
	);
	const borrowed = borrowedSteps(
		request,
		original.nodes,
		original.edges,
		nodeMatcher(original.nodes),
	).flatMap(({ arrows }) =>
		edgeLinks(
			original.nodes,
			arrows.map(([source, target]) => ({ source, target })),
		),
	);
	return (
		keepsLabels(original.nodes.filter(named), repaired.nodes, nodeLabel) &&
		(rerouted ||
			keepsLinks(
				edgeLinks(original.nodes, original.edges),
				edgeLinks(repaired.nodes, repaired.edges),
				new Set(borrowed),
			))
	);
}

export const flowchartCoverage = { check: flowchartIssues, keeps: keepsFlowchartStructure };
