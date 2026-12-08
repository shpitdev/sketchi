import { type FlowchartDocumentEdge, type FlowchartEdgeEnd } from "./document-schemas";

export function flowchartEdgeEndIds(end: FlowchartEdgeEnd): readonly string[] {
	return typeof end === "string" ? [end] : end;
}

export interface FlowchartDocumentPair {
	readonly source: string;
	readonly target: string;
	readonly label?: string;
	readonly edgeIndex: number;
}

export function flowchartDocumentPairCount(edges: readonly FlowchartDocumentEdge[]): number {
	let count = 0;
	for (const [from, to] of edges)
		count += flowchartEdgeEndIds(from).length * flowchartEdgeEndIds(to).length;
	return count;
}

export function flowchartDocumentPairs(
	edges: readonly FlowchartDocumentEdge[],
): FlowchartDocumentPair[] {
	return edges.flatMap(([from, to, label], index) => {
		const trimmed = label?.trim();
		return flowchartEdgeEndIds(from).flatMap((source) =>
			flowchartEdgeEndIds(to).map((target) => ({
				source,
				target,
				...(trimmed ? { label: trimmed } : {}),
				edgeIndex: index,
			})),
		);
	});
}

export function flowchartEdgeId(source: string, target: string): string {
	return `${source}->${target}`;
}
