import { type FlowchartNodeKind } from "./diagram-schemas";
import { type FlowchartDocumentPair } from "./edge-pairs";

export function marksDecision(node: {
	readonly label: string;
	readonly diamond?: boolean;
}): boolean {
	return node.diamond === true || node.label.trim().endsWith("?");
}

interface Degrees {
	incoming: number;
	outgoing: number;
}

// A labeled edge alone never makes a decision: an architecture's "write orders" stays a plain
// labeled edge.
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
		const decision = outgoing >= 1 && marksDecision(node);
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
