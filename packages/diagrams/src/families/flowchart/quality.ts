import { diagramGroupMembership, unjoinedComponents } from "./document/component-checks";
import { type FlowchartDiagram } from "./document/diagram-schemas";
import { type QualityCheck, type QualityReport } from "../../build/quality-report";

const GENERIC_LABEL = /^(node|step|item|box|thing|process|task)\s*\d*$/i;
const GENERIC_TITLE = /^(diagram|untitled|flowchart|chart|sketch)$/i;

function connectedComponentCount(diagram: FlowchartDiagram): number {
	const adjacency = new Map<string, string[]>();
	for (const node of diagram.nodes) {
		adjacency.set(node.id, []);
	}
	for (const edge of diagram.edges) {
		adjacency.get(edge.source)?.push(edge.target);
		adjacency.get(edge.target)?.push(edge.source);
	}

	const seen = new Set<string>();
	let components = 0;
	for (const node of diagram.nodes) {
		if (seen.has(node.id)) {
			continue;
		}
		components += 1;
		const queue = [node.id];
		seen.add(node.id);
		while (queue.length > 0) {
			const current = queue.pop();
			if (current === undefined) {
				break;
			}
			for (const neighbor of adjacency.get(current) ?? []) {
				if (!seen.has(neighbor)) {
					seen.add(neighbor);
					queue.push(neighbor);
				}
			}
		}
	}
	return components;
}

function nodeRefs(nodes: FlowchartDiagram["nodes"]): QualityCheck["refs"] {
	return nodes.map((node) => ({ kind: "node", id: node.id }));
}

interface QualityTally {
	readonly checks: QualityCheck[];
	penalty: number;
}

function fault(
	tally: QualityTally,
	points: number,
	message: string,
	details: Pick<QualityCheck, "code" | "refs">,
	error = false,
): void {
	tally.penalty += points;
	tally.checks.push({
		...details,
		passed: false,
		severity: error ? "error" : "warning",
		message,
	});
}

function connectionFaults(diagram: FlowchartDiagram, tally: QualityTally): void {
	const degree = new Map<string, number>();
	for (const edge of diagram.edges) {
		degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
		degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
	}

	if (diagram.nodes.length > 1 && diagram.edges.length === 0) {
		fault(
			tally,
			5,
			"no edges at all — every node floats unconnected",
			{ code: "disconnected_graph", refs: nodeRefs(diagram.nodes) },
			true,
		);
		return;
	}
	const nodeIds = diagram.nodes.map((node) => node.id);
	const unjoined =
		diagram.depicts === "components"
			? unjoinedComponents(nodeIds, diagram.edges, diagramGroupMembership(diagram))
			: new Set(nodeIds);
	if (unjoined.size === 0) return;
	const orphans = diagram.nodes.filter(
		(node) => unjoined.has(node.id) && (degree.get(node.id) ?? 0) === 0,
	);
	if (orphans.length > 0 && diagram.nodes.length > 1) {
		fault(
			tally,
			Math.min(1.5 * orphans.length, 4.5),
			`unconnected node(s): ${orphans.map((node) => node.id).join(", ")}`,
			{ code: "disconnected_graph", refs: nodeRefs(orphans) },
			true,
		);
	}
	const components = connectedComponentCount(diagram);
	if (components > 1 && orphans.length === 0) {
		fault(
			tally,
			2,
			`diagram splits into ${components} disconnected islands`,
			{ code: "disconnected_graph", refs: nodeRefs(diagram.nodes) },
			true,
		);
	}
}

// Size has no penalty: the family limit decides how many steps a flowchart holds,
function sparseFault(diagram: FlowchartDiagram, tally: QualityTally): void {
	if (diagram.nodes.length < 3 && diagram.depicts !== "components") {
		fault(tally, 2, "too sparse — a useful flow needs at least 3 nodes", {
			code: "graph_too_sparse",
			refs: [{ kind: "diagram", id: diagram.id, path: "spec.nodes" }],
		});
	}
}

// A request may name the same step on two branches; the repeat is reported, never rejected.
function duplicateLabelFault(diagram: FlowchartDiagram, tally: QualityTally): void {
	const labelCounts = new Map<string, number>();
	for (const node of diagram.nodes) {
		const key = node.label.trim().toLowerCase();
		labelCounts.set(key, (labelCounts.get(key) ?? 0) + 1);
	}
	const duplicates = [...labelCounts.entries()].filter(([, count]) => count > 1);
	if (duplicates.length > 0) {
		fault(tally, 0, `duplicate label(s): ${duplicates.map(([label]) => `"${label}"`).join(", ")}`, {
			code: "duplicate_label",
			refs: nodeRefs(
				diagram.nodes.filter((node) => (labelCounts.get(node.label.trim().toLowerCase()) ?? 0) > 1),
			),
		});
	}
}

function decisionFaults(diagram: FlowchartDiagram, tally: QualityTally): void {
	const outgoing = new Map<string, FlowchartDiagram["edges"]>();
	for (const edge of diagram.edges) {
		outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), edge]);
	}
	let unlabeledBranches = 0;
	for (const node of diagram.nodes) {
		if (node.kind !== "decision") {
			if (node.label.endsWith("?")) {
				fault(
					tally,
					0,
					`question label on non-decision node "${node.id}"; use kind "decision" only for branch points`,
					{ code: "question_label_not_decision", refs: nodeRefs([node]) },
				);
			}
			continue;
		}
		// A question with one stated way on stays as written: inventing a second branch
		const branches = outgoing.get(node.id) ?? [];
		if (branches.length >= 2 && branches.some((edge) => !edge.label)) {
			unlabeledBranches += 1;
			fault(tally, 0, `label every branch out of decision "${node.id}" (yes/no, …)`, {
				code: "unlabeled_decision_branch",
				refs: nodeRefs([node]),
			});
		}
	}
	tally.penalty += Math.min(unlabeledBranches, 3);
}

function labelFaults(diagram: FlowchartDiagram, tally: QualityTally): void {
	const longLabels = diagram.nodes.filter((node) => node.label.length > 42);
	if (longLabels.length > 0) {
		fault(
			tally,
			Math.min(0.5 * longLabels.length, 2),
			`shorten label(s): ${longLabels.map((node) => node.id).join(", ")}`,
			{ code: "label_too_long", refs: nodeRefs(longLabels) },
		);
	}

	const genericLabels = diagram.nodes.filter((node) => GENERIC_LABEL.test(node.label.trim()));
	if (genericLabels.length > 0) {
		fault(
			tally,
			Math.min(genericLabels.length, 3),
			`generic label(s) say nothing: ${genericLabels.map((node) => `"${node.label}"`).join(", ")}`,
			{ code: "generic_label", refs: nodeRefs(genericLabels) },
		);
	}

	if (diagram.title.trim().length < 4 || GENERIC_TITLE.test(diagram.title.trim())) {
		fault(tally, 0.5, "give the diagram a specific title", {
			code: "weak_title",
			refs: [{ kind: "diagram", id: diagram.id, path: "spec.title" }],
		});
	}
}

export function assessFlowchartQuality(
	diagram: FlowchartDiagram,
	threshold: number,
): QualityReport {
	const tally: QualityTally = { checks: [], penalty: 0 };
	connectionFaults(diagram, tally);
	sparseFault(diagram, tally);
	duplicateLabelFault(diagram, tally);
	decisionFaults(diagram, tally);
	labelFaults(diagram, tally);

	const score = Math.max(0, Math.round((10 - tally.penalty) * 10) / 10);
	return {
		accepted: score >= threshold && !tally.checks.some((check) => check.severity === "error"),
		score,
		threshold,
		summary: {
			nodeCount: diagram.nodes.length,
			edgeCount: diagram.edges.length,
		},
		checks: tally.checks,
	};
}
