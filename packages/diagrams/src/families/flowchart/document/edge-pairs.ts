import { type FlowchartDocumentEdge, type FlowchartEdgeEnd } from "./document-schemas";

/** The ids one edge end names. */
export function flowchartEdgeEndIds(end: FlowchartEdgeEnd): readonly string[] {
	return typeof end === "string" ? [end] : end;
}

/** One drawn edge: an end expanded to a single id on each side. */
export interface FlowchartDocumentPair {
	readonly source: string;
	readonly target: string;
	readonly label?: string;
	/** Index of the authored edge it came from. */
	readonly index: number;
}

/** How many pairs the edges draw once each list end is expanded, counted without expanding them. */
export function flowchartDocumentPairCount(edges: readonly FlowchartDocumentEdge[]): number {
	let count = 0;
	for (const [from, to] of edges)
		count += flowchartEdgeEndIds(from).length * flowchartEdgeEndIds(to).length;
	return count;
}

/** Each authored edge expanded into one pair per id on each side, blank labels dropped. */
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
				index,
			})),
		);
	});
}

/** The internal edge id of a pair: its two ends. */
export function flowchartEdgeId(source: string, target: string): string {
	return `${source}->${target}`;
}
