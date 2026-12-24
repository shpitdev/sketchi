import { quoted, unknownFlowchartIdHint } from "./document-ids";
import {
	flowchartNodeLabel,
	type FlowchartDocument,
	type FlowchartEdgeEnd,
} from "./document-schemas";

// Letters and digits of any script count, so a non-Latin label keeps its key.
function flowchartReferenceKey(reference: string): string {
	return reference
		.trim()
		.replace(/[^\p{L}\p{N}_-]+$/gu, "")
		.toLowerCase()
		.replace(/[-_\s]+/gu, "-");
}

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

type ArrowEndOwner = Pick<FlowchartDocument, "depicts" | "groups" | "nodes">;

/** What an arrow may end on, with its label. A workflow's arrows never end on a group. */
export function flowchartArrowEnds({
	depicts,
	groups = {},
	nodes,
}: ArrowEndOwner): (readonly [id: string, label: string])[] {
	return [
		...Object.entries(nodes).map(([id, node]) => [id, flowchartNodeLabel(node)] as const),
		...(depicts === "components"
			? Object.entries(groups).map(([id, { label }]) => [id, label] as const)
			: []),
	];
}

/**
 * The node or group an arrow end names in a components drawing: by id, else by exact label, else by
 * loose spelling of either. A name that several share at one step means none of them, so it stops
 * there and never falls through to a looser step.
 */
export function resolveComponentArrowEnd(
	reference: string,
	owner: ArrowEndOwner,
):
	| { readonly id: string; readonly by: "id" | "spelling" | "label" }
	| { readonly sharedBy: readonly string[] }
	| undefined {
	const ends = flowchartArrowEnds(owner);
	if (ends.some(([id]) => id === reference)) return { id: reference, by: "id" };
	const key = flowchartReferenceKey(reference);
	const spells = (name: string) => key !== "" && flowchartReferenceKey(name) === key;
	const labeled = ends.filter(([, label]) => label === reference);
	const [named, ...others] =
		labeled.length > 0 ? labeled : ends.filter(([id, label]) => spells(id) || spells(label));
	if (named === undefined) return undefined;
	if (others.length > 0) return { sharedBy: [named, ...others].map(([id]) => id) };
	return { id: named[0], by: labeled.length === 0 && spells(named[0]) ? "spelling" : "label" };
}

/** Why an arrow end names nothing the document declares, and which id to write instead. */
export function unknownArrowEnd(
	reference: string,
	owner: ArrowEndOwner,
): { readonly problem: string; readonly hint: string } {
	const ends = flowchartArrowEnds(owner);
	const found =
		owner.depicts === "components" ? resolveComponentArrowEnd(reference, owner) : undefined;
	if (found && "sharedBy" in found)
		return {
			problem: `names "${reference}", which could mean any of ${quoted(found.sharedBy)}.`,
			hint: `Use one of these ids: ${quoted(found.sharedBy)}.`,
		};
	const noun = ends.length > Object.keys(owner.nodes).length ? "node or group" : "node";
	return {
		problem: `names "${reference}", which is no ${noun}.`,
		hint: unknownFlowchartIdHint(
			reference,
			ends.map(([id]) => id),
			noun,
		),
	};
}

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
	const componentEnd = (reference: string, path: string): string => {
		const found = resolveComponentArrowEnd(reference, document);
		if (!found || "sharedBy" in found || found.by === "id") return reference;
		notes.push(
			`${path}: resolved ${JSON.stringify(reference)} to declared id ${JSON.stringify(found.id)}.`,
		);
		return found.id;
	};
	const arrowEnd = document.depicts === "components" ? componentEnd : resolve;
	const end = (value: FlowchartEdgeEnd, path: string): FlowchartEdgeEnd =>
		typeof value === "string"
			? arrowEnd(value, path)
			: value.map((id, i) => arrowEnd(id, `${path}[${i}]`));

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
