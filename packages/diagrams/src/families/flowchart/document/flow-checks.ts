import { type FlowchartNodeKind, type FlowchartValidationIssue } from "./diagram-schemas";
import { flowchartEdgeId, type FlowchartDocumentPair } from "./edge-pairs";

export function checkFlow(
	nodes: readonly { readonly id: string; readonly label: string }[],
	pairs: readonly FlowchartDocumentPair[],
	kinds: ReadonlyMap<string, FlowchartNodeKind>,
	issues: FlowchartValidationIssue[],
): void {
	const outgoing = new Map<string, FlowchartDocumentPair[]>();
	const incoming = new Map<string, FlowchartDocumentPair[]>();
	for (const pair of pairs) {
		outgoing.set(pair.source, [...(outgoing.get(pair.source) ?? []), pair]);
		incoming.set(pair.target, [...(incoming.get(pair.target) ?? []), pair]);
	}
	if (nodes.length > 1) {
		for (const node of nodes) {
			if (!outgoing.has(node.id) && !incoming.has(node.id)) {
				issues.push({
					code: "isolated_node",
					ref: { kind: "node", id: node.id, path: `nodes.${node.id}` },
					message: `Node "${node.id}" has no edges.`,
					hint: "Connect it where the flow reaches it, or remove it.",
				});
			}
		}
	}
	for (const node of nodes) {
		if (kinds.get(node.id) !== "decision") continue;
		const exits = outgoing.get(node.id) ?? [];
		if (exits.length < 2) continue;
		for (const exit of exits.filter((pair) => !pair.label)) {
			issues.push({
				code: "unlabeled_decision_branch",
				ref: {
					kind: "edge",
					id: flowchartEdgeId(exit.source, exit.target),
					path: `edges[${exit.index}]`,
				},
				message: `Decision "${node.id}" has an unlabeled branch to "${exit.target}".`,
				hint: 'Label every branch of a question, such as "yes" and "no".',
			});
		}
		// One edge whose end lists several steps is one branch: its label fans out.
		const seen = new Map<string, number>();
		for (const exit of exits) {
			const label = exit.label?.toLowerCase();
			if (label === undefined) continue;
			const first = seen.get(label);
			if (first !== undefined && first !== exit.index) {
				issues.push({
					code: "duplicate_decision_branch_label",
					ref: { kind: "node", id: node.id, path: `edges[${exit.index}][2]` },
					message: `Decision "${node.id}" repeats the branch label "${exit.label}".`,
					hint: `Give each branch of the same question its own label; a branch that leads to several steps lists them in one edge: ["${node.id}", ["${exit.target}", "…"], "${exit.label}"].`,
				});
			}
			if (first === undefined) seen.set(label, exit.index);
		}
	}

	const reach = (from: readonly string[], next: (id: string) => readonly string[]) => {
		const seen = new Set<string>();
		const queue = [...from];
		while (queue.length > 0) {
			const id = queue.pop();
			if (id === undefined || seen.has(id)) continue;
			seen.add(id);
			queue.push(...next(id));
		}
		return seen;
	};
	// Entries by the edges alone: what nothing enters, else the first node written. A
	// question can be an entry too.
	const unentered = nodes.filter((node) => !incoming.has(node.id)).map((node) => node.id);
	const first = nodes[0]?.id;
	const entries = unentered.length > 0 ? unentered : first === undefined ? [] : [first];
	const reached = reach(entries, (id) => (outgoing.get(id) ?? []).map((pair) => pair.target));
	for (const node of nodes) {
		if (reached.has(node.id) || !incoming.has(node.id)) continue;
		issues.push({
			code: "unreachable_node",
			ref: { kind: "node", id: node.id, path: `nodes.${node.id}` },
			message: `Node "${node.id}" is only reached from a loop nothing enters.`,
			hint: "Connect the loop to the flow that reaches it.",
		});
	}
	const ends = nodes.filter((node) => !outgoing.has(node.id)).map((node) => node.id);
	const reachesEnd = reach(ends, (id) => (incoming.get(id) ?? []).map((pair) => pair.source));
	for (const node of nodes) {
		if (reachesEnd.has(node.id) || !outgoing.has(node.id)) continue;
		issues.push({
			code: "nonterminating_node",
			ref: { kind: "node", id: node.id, path: `nodes.${node.id}` },
			message: `Node "${node.id}" is in a loop with no way out.`,
			hint: "Give the loop an exit to a step that ends the flow.",
		});
	}
}
