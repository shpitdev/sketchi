import { type FlowchartDocument, type FlowchartEdgeEnd } from "./document-schemas";

/**
 * The spelling of a reference that case, separators and trailing punctuation do not change.
 * Letters and digits of any script count, so a non-Latin label keeps its key.
 */
function flowchartReferenceKey(reference: string): string {
	return reference
		.trim()
		.replace(/[^\p{L}\p{N}_-]+$/gu, "")
		.toLowerCase()
		.replace(/[-_\s]+/gu, "-");
}

/**
 * Resolve a reference to one declared id, trying in turn the id itself, the one label it spells
 * exactly, the one id it spells differently, then the one label it spells differently. An
 * ambiguous or unknown reference resolves to nothing.
 */
export function resolveFlowchartReference(
	reference: string,
	declared: Iterable<readonly [id: string, label?: string]>,
): { readonly id: string; readonly by: "id" | "spelling" | "label" } | undefined {
	const entries = [...declared];
	if (entries.some(([id]) => id === reference)) return { id: reference, by: "id" };
	const unique = (matches: readonly (readonly [string, string?])[]) =>
		matches.length === 1 ? matches[0]?.[0] : undefined;
	const labeled = unique(entries.filter(([, label]) => label === reference));
	if (labeled !== undefined) return { id: labeled, by: "label" };
	const key = flowchartReferenceKey(reference);
	if (key === "") return undefined;
	const spelled = unique(entries.filter(([id]) => flowchartReferenceKey(id) === key));
	if (spelled !== undefined) return { id: spelled, by: "spelling" };
	const spelledLabel = unique(
		entries.filter(([, label]) => label !== undefined && flowchartReferenceKey(label) === key),
	);
	return spelledLabel === undefined ? undefined : { id: spelledLabel, by: "label" };
}

/** Resolve only unique spelling variants of declared ids; exact ids always win. */
export function resolveFlowchartReferences(document: FlowchartDocument): {
	readonly document: FlowchartDocument;
	readonly notes: readonly string[];
} {
	const key = flowchartReferenceKey;
	const notes: string[] = [];
	const resolver = (ids: readonly string[]) => {
		const exact = new Set(ids);
		const matches = new Map<string, string[]>();
		for (const id of ids) matches.set(key(id), [...(matches.get(key(id)) ?? []), id]);
		return (id: string, path: string): string => {
			if (exact.has(id)) return id;
			const candidates = matches.get(key(id));
			const found = candidates?.length === 1 ? candidates[0] : undefined;
			if (found === undefined) return id;
			notes.push(
				`${path}: resolved ${JSON.stringify(id)} to declared id ${JSON.stringify(found)}.`,
			);
			return found;
		};
	};
	const groupIds = Object.keys(document.groups ?? {});
	const resolve = resolver([...Object.keys(document.nodes), ...groupIds]);
	const groupRef = resolver(groupIds);
	const laneRef = resolver(Object.keys(document.lanes ?? {}));
	const end = (value: FlowchartEdgeEnd, path: string): FlowchartEdgeEnd =>
		typeof value === "string"
			? resolve(value, path)
			: value.map((id, i) => resolve(id, `${path}[${i}]`));

	return {
		document: {
			...document,
			edges: document.edges.map(([from, to, label], i) => {
				const pair = [end(from, `edges[${i}][0]`), end(to, `edges[${i}][1]`)] as const;
				return label === undefined ? pair : [...pair, label];
			}),
			nodes: Object.fromEntries(
				Object.entries(document.nodes).map(([id, node]) => [
					id,
					typeof node === "string"
						? node
						: {
								...node,
								...(node.group ? { group: groupRef(node.group, `nodes.${id}.group`) } : {}),
								...(node.lane ? { lane: laneRef(node.lane, `nodes.${id}.lane`) } : {}),
							},
				]),
			),
			...(document.groups
				? {
						groups: Object.fromEntries(
							Object.entries(document.groups).map(([id, group]) => [
								id,
								{
									...group,
									...(group.contains
										? {
												contains: group.contains.map((member, i) =>
													resolve(member, `groups.${id}.contains[${i}]`),
												),
											}
										: {}),
								},
							]),
						),
					}
				: {}),
		},
		notes,
	};
}
