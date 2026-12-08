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
	).flatMap(({ arrowsToRemove }) =>
		edgeLinks(
			original.nodes,
			arrowsToRemove.map(([source, target]) => ({ source, target })),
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
