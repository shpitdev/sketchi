import { type FlowchartNodeKind } from "./diagram-schemas";
import { type FlowchartDocumentPair } from "./edge-pairs";

/** Whether a label asks a question: a decision whatever its edges. */
function asksQuestion(label: string): boolean {
	return label.trim().endsWith("?");
}

interface Degrees {
	incoming: number;
	outgoing: number;
}

/**
 * Roles read from the edges. A decision is a node whose label asks a question, or
 * that is drawn as a diamond, and that something leaves; labeled edges out of any other node (an architecture's
 * "write orders", "publish jobs") stay plain labeled edges. Any other node nothing
 * enters is an entry (start) and one nothing leaves an end.
 * When every node is entered, as when a loop returns to the first step, the first
 * node written is the entry.
 */
export function deriveFlowchartKinds(
	nodes: readonly { readonly id: string; readonly label: string; readonly diamond?: boolean }[],
	pairs: readonly Pick<FlowchartDocumentPair, "source" | "target" | "label">[],
): Map<string, FlowchartNodeKind> {
	const degrees = new Map<string, Degrees>(
		nodes.map((node) => [node.id, { incoming: 0, outgoing: 0 }]),
	);
	for (const pair of pairs) {
		const source = degrees.get(pair.source);
		const target = degrees.get(pair.target);
		if (source) {
			source.outgoing += 1;
		}
		if (target) target.incoming += 1;
	}
	const kinds = new Map<string, FlowchartNodeKind>();
	for (const node of nodes) {
		const { incoming, outgoing } = degrees.get(node.id) ?? { incoming: 0, outgoing: 0 };
		const decision = outgoing >= 1 && (node.diamond === true || asksQuestion(node.label));
		kinds.set(
			node.id,
			decision ? "decision" : incoming === 0 ? "start" : outgoing === 0 ? "end" : "process",
		);
	}
	const first = nodes[0];
	if (
		first &&
		![...kinds.values()].includes("start") &&
		kinds.get(first.id) !== "decision" &&
		kinds.get(first.id) !== "end"
	) {
		kinds.set(first.id, "start");
	}
	return kinds;
}
