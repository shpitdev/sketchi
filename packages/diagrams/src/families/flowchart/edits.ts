import { Schema, Predicate } from "effect";

import {
	FLOWCHART_NODE_SHAPES,
	FLOWCHART_ZONE_KINDS,
	FlowchartDepictsSchema,
	FlowchartNodeColorSchema,
	FlowchartNodePositionSchema,
	FlowchartRequestedShapeSchema,
	FLOWCHART_MAX_EDGES,
} from "./document/diagram-schemas";
import {
	FLOWCHART_DIRECTIONS,
	FlowchartDocumentEdgeSchema,
	FlowchartDocumentNodeSchema,
	FlowchartNodeIconSchema,
	FlowchartEdgeEndSchema,
	FlowchartLogosSchema,
	flowchartNodeDetails,
	type FlowchartDocument,
	type FlowchartDocumentEdge,
	type FlowchartEdgeEnd,
	type FlowchartDocumentGroup,
	type FlowchartDocumentLane,
	type FlowchartDocumentNode,
	type FlowchartDocumentNodeDetails,
} from "./document/document-schemas";
import { flowchartDocumentPairCount, flowchartEdgeEndIds } from "./document/edge-pairs";
import { groupsAround } from "./document/component-checks";
import { flowchartGroupTree } from "./document/containment";
import {
	flowchartArrowEnds,
	resolveComponentArrowEnd,
	resolveFlowchartReference,
	unknownArrowEnd,
} from "./document/references";
import { unknownFlowchartIdHint } from "./document/document-ids";

const Label = Schema.NonEmptyString;

const NodeChangeSchema = Schema.Struct({
	label: Schema.optionalKey(Label),
	note: Schema.optionalKey(Schema.NullOr(Schema.NonEmptyString)),
	shape: Schema.optionalKey(Schema.NullOr(Schema.Literals([...FLOWCHART_NODE_SHAPES, "diamond"]))),
	requestedShape: Schema.optionalKey(Schema.NullOr(FlowchartRequestedShapeSchema)),
	icon: Schema.optionalKey(FlowchartNodeIconSchema),
	group: Schema.optionalKey(Schema.NullOr(Schema.NonEmptyString)),
	lane: Schema.optionalKey(Schema.NullOr(Schema.NonEmptyString)),
	color: Schema.optionalKey(Schema.NullOr(FlowchartNodeColorSchema)),
	position: Schema.optionalKey(Schema.NullOr(FlowchartNodePositionSchema)),
});

const GroupChangeSchema = Schema.Struct({
	label: Schema.optionalKey(Label),
	kind: Schema.optionalKey(Schema.NullOr(Schema.Literals(FLOWCHART_ZONE_KINDS))),
	contains: Schema.optionalKey(Schema.Array(Schema.NonEmptyString)),
});

const FlowchartInsertEditSchema = Schema.Struct({
	op: Schema.Literal("insert"),
	node: Schema.Record(Schema.String, FlowchartDocumentNodeSchema),
	between: Schema.Tuple([Schema.NonEmptyString, Schema.NonEmptyString]),
});

const FlowchartSetEditSchema = Schema.Struct({
	op: Schema.Literal("set"),
	title: Schema.optionalKey(Schema.NonEmptyString),
	depicts: Schema.optionalKey(Schema.NullOr(FlowchartDepictsSchema)),
	direction: Schema.optionalKey(Schema.Literals(FLOWCHART_DIRECTIONS)),
	curved: Schema.optionalKey(Schema.Boolean),
	logos: Schema.optionalKey(FlowchartLogosSchema),
	nodes: Schema.optionalKey(
		Schema.Record(
			Schema.String,
			Schema.NullOr(Schema.Union([FlowchartDocumentNodeSchema, NodeChangeSchema])),
		),
	),
	groups: Schema.optionalKey(Schema.Record(Schema.String, Schema.NullOr(GroupChangeSchema))),
	lanes: Schema.optionalKey(Schema.Record(Schema.String, Schema.NullOr(Label))),
});

const FlowchartConnectEditSchema = Schema.Struct({
	op: Schema.Literal("connect"),
	edges: Schema.Array(FlowchartDocumentEdgeSchema),
});

const FlowchartDisconnectEditSchema = Schema.Struct({
	op: Schema.Literal("disconnect"),
	edges: Schema.Array(Schema.Tuple([FlowchartEdgeEndSchema, FlowchartEdgeEndSchema])),
});

const FlowchartEditSchema = Schema.Union([
	FlowchartInsertEditSchema,
	FlowchartSetEditSchema,
	FlowchartConnectEditSchema,
	FlowchartDisconnectEditSchema,
]);
export type FlowchartEdit = typeof FlowchartEditSchema.Type;

export const FlowchartEditsSchema = Schema.Array(FlowchartEditSchema).check(
	Schema.isMinLength(1, { message: "Expected at least one edit" }),
);

interface FlowchartEditIssue {
	readonly code: "unknown_edit_target" | "invalid_edit";
	readonly path: string;
	readonly message: string;
	readonly hint: string;
}

export type FlowchartEditResult =
	| {
			readonly ok: true;
			readonly document: FlowchartDocument;
			readonly notes: readonly string[];
	  }
	| { readonly ok: false; readonly issues: readonly FlowchartEditIssue[] };

interface Edge {
	readonly source: string;
	readonly target: string;
	readonly label?: string;
	readonly branch: number;
}
type Mutable = {
	title: string;
	id?: string;
	depicts?: FlowchartDocument["depicts"] | null;
	direction?: FlowchartDocument["direction"];
	curved?: boolean;
	logos?: FlowchartDocument["logos"];
	nodes: [string, FlowchartDocumentNode][];
	edges: Edge[];
	groups: [string, FlowchartDocumentGroup][];
	lanes: [string, FlowchartDocumentLane][];
};

const pairKey = (source: string, target: string) => `${source}\u0000${target}`;
const branchLabelKey = (label: string | undefined) => label?.trim() ?? "";

function singlePairs(edges: readonly FlowchartDocumentEdge[], firstBranch = 0): Edge[] {
	return edges.flatMap(([from, to, label], index) =>
		flowchartEdgeEndIds(from).flatMap((source) =>
			flowchartEdgeEndIds(to).map((target) => ({
				source,
				target,
				...(label === undefined ? {} : { label }),
				branch: firstBranch + index,
			})),
		),
	);
}

const ends = (edge: Edge) => [edge.source, edge.target] as const;

function documentEdges(edges: readonly Edge[]): FlowchartDocumentEdge[] {
	const branches = new Map<
		string,
		{ source: string; targets: [string, ...string[]]; label?: string }
	>();
	for (const edge of edges) {
		const key = `${edge.branch}:${edge.source}`;
		const branch = branches.get(key);
		if (branch) branch.targets.push(edge.target);
		else
			branches.set(key, {
				source: edge.source,
				targets: [edge.target],
				...(edge.label === undefined ? {} : { label: edge.label }),
			});
	}
	return [...branches.values()].map(({ source, targets, label }) => {
		const target = targets.length === 1 ? targets[0] : targets;
		return label === undefined ? [source, target] : [source, target, label];
	});
}

function upsert<V>(entries: [string, V][], id: string, value: V, after?: string): [string, V][] {
	const index = entries.findIndex(([key]) => key === id);
	if (index >= 0) return entries.map((entry, at) => (at === index ? [id, value] : entry));
	const position = after === undefined ? -1 : entries.findIndex(([key]) => key === after);
	if (position < 0) return [...entries, [id, value]];
	return [...entries.slice(0, position + 1), [id, value], ...entries.slice(position + 1)];
}

function removeNodeFromGroups(state: Mutable, id: string, affected: ReadonlySet<string>): void {
	state.groups = state.groups.map(([key, group]) => [
		key,
		group.contains === undefined
			? group
			: { ...group, contains: group.contains.filter((member) => member !== id) },
	]);
	const tree = flowchartGroupTree(toDocument(state));
	const used = new Set<string>();
	for (const group of tree.nodeGroup.values()) {
		for (
			let current: string | undefined = group;
			current !== undefined && !used.has(current);
			current = tree.groupParent.get(current)
		)
			used.add(current);
	}
	const emptied = new Set(
		state.groups.filter(([key]) => affected.has(key) && !used.has(key)).map(([key]) => key),
	);
	state.groups = state.groups
		.filter(([key]) => !emptied.has(key))
		.map(([key, group]) => [
			key,
			group.contains === undefined
				? group
				: { ...group, contains: group.contains.filter((member) => !emptied.has(member)) },
		]);
}

function mergeNode(
	current: FlowchartDocumentNode,
	change: FlowchartDocumentNode | typeof NodeChangeSchema.Type,
): FlowchartDocumentNode {
	if (typeof change === "string") {
		return typeof current === "string" ? change : { ...current, label: change };
	}
	const merged: Record<string, unknown> = { ...flowchartNodeDetails(current) };
	if (change.shape !== undefined) delete merged["requestedShape"];
	for (const [key, value] of Object.entries(change)) {
		if (value === null && key !== "icon") delete merged[key];
		else merged[key] = value;
	}
	const details = merged as unknown as FlowchartDocumentNodeDetails;
	return Object.keys(details).length === 1 ? details.label : details;
}

function setContainers<C extends { readonly label: string; readonly contains?: readonly string[] }>(
	entries: [string, C][],
	changes: Readonly<Record<string, Record<string, unknown> | null>> | undefined,
	collection: "group" | "lane",
	at: string,
	issues: FlowchartEditIssue[],
): [string, C][] {
	let result = entries;
	for (const [id, change] of Object.entries(changes ?? {})) {
		const path = `${at}.${collection}s.${id}`;
		const current = result.find(([key]) => key === id)?.[1];
		if (change === null) {
			if (current === undefined) {
				issues.push({
					code: "unknown_edit_target",
					path,
					message: `${at} removes ${collection} "${id}", which does not exist.`,
					hint: unknownFlowchartIdHint(
						id,
						result.map(([key]) => key),
						collection,
					),
				});
				continue;
			}
			result = result
				.filter(([key]) => key !== id)
				.map(([key, container]): [string, C] => {
					if (!container.contains?.includes(id)) return [key, container];
					const contains = [
						...new Set(
							container.contains.flatMap((member) =>
								member === id ? (current.contains ?? []) : [member],
							),
						),
					];
					return [key, { ...container, contains }];
				});
			continue;
		}
		const merged: Record<string, unknown> = { ...current };
		for (const [field, value] of Object.entries(change)) {
			if (value === null) delete merged[field];
			else merged[field] = value;
		}
		const { label, contains } = merged;
		if (typeof label !== "string" || (contains !== undefined && !Array.isArray(contains))) {
			issues.push({
				code: "invalid_edit",
				path,
				message:
					current === undefined
						? `${at} adds ${collection} "${id}" without a label.`
						: `${at} leaves ${collection} "${id}" invalid.`,
				hint:
					current === undefined
						? `Give the new ${collection} a label and assign its nodes with group or contains.`
						: `Remove the ${collection} with null instead.`,
			});
			continue;
		}
		result = upsert(result, id, merged as unknown as C);
	}
	return result;
}

function setLanes(
	entries: [string, string][],
	changes: Readonly<Record<string, string | null>> | undefined,
	at: string,
	issues: FlowchartEditIssue[],
): [string, string][] {
	let result = entries;
	for (const [id, label] of Object.entries(changes ?? {})) {
		if (label !== null) {
			result = upsert(result, id, label);
			continue;
		}
		if (!result.some(([key]) => key === id)) {
			issues.push({
				code: "unknown_edit_target",
				path: `${at}.lanes.${id}`,
				message: `${at} removes lane "${id}", which does not exist.`,
				hint: unknownFlowchartIdHint(
					id,
					result.map(([key]) => key),
					"lane",
				),
			});
			continue;
		}
		result = result.filter(([key]) => key !== id);
	}
	return result;
}

function compact<V>(entries: readonly [string, V][]): Record<string, V> | undefined {
	return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

function toDocument(state: Mutable): FlowchartDocument {
	const groups = compact(state.groups);
	const lanes = compact(state.lanes);
	return {
		...(state.id === undefined ? {} : { id: state.id }),
		title: state.title,
		...(state.depicts ? { depicts: state.depicts } : {}),
		...(state.direction === undefined ? {} : { direction: state.direction }),
		...(state.curved === true ? { curved: true } : {}),
		...(state.logos === undefined ? {} : { logos: state.logos }),
		nodes: Object.fromEntries(state.nodes),
		edges: documentEdges(state.edges),
		...(groups ? { groups } : {}),
		...(lanes ? { lanes } : {}),
	};
}

function mergeChanges(left: unknown, right: unknown): unknown {
	if (left === null || right === null) return left === right ? null : undefined;
	const fields = (value: unknown): Record<string, unknown> | undefined =>
		typeof value === "string" ? { label: value } : Predicate.isObject(value) ? value : undefined;
	const a = fields(left);
	const b = fields(right);
	if (a === undefined || b === undefined) return left === right ? left : undefined;
	for (const [field, value] of Object.entries(b)) {
		if (field in a && JSON.stringify(a[field]) !== JSON.stringify(value)) return undefined;
	}
	const merged = { ...a, ...b };
	return typeof left === "string" && typeof right === "string" ? left : merged;
}

const NODE_DETAIL_FIELDS = new Set([
	"label",
	"note",
	"shape",
	"requestedShape",
	"icon",
	"color",
	"group",
	"lane",
]);

// Models often write an inserted node flat, as { id, label, … }. { id } alone names a node the
// edits already declared, which has no node value of its own here.
function insertedNodeEntries(
	node: Readonly<Record<string, FlowchartDocumentNode>>,
): [string, FlowchartDocumentNode | undefined][] {
	const { id, ...details } = node;
	if (typeof id === "string" && Object.keys(details).length === 0) return [[id, undefined]];
	const flat =
		typeof id === "string" &&
		typeof details["label"] === "string" &&
		Object.entries(details).every(
			([field, value]) => NODE_DETAIL_FIELDS.has(field) && typeof value === "string",
		);
	if (!flat) return Object.entries(node);
	return [
		[
			id,
			Object.keys(details).length === 1
				? details["label"]
				: (details as unknown as FlowchartDocumentNodeDetails),
		],
	];
}

interface EditSession {
	readonly state: Mutable;
	nextBranch: number;
	readonly issues: FlowchartEditIssue[];
	readonly notes: string[];
	readonly bridges: Set<Edge>;
	readonly added: Set<Edge>;
	/**
	 * Edges that went away with a removed node, each with the edge that joined its neighbours.
	 * Disconnecting one is not a mistake, and disconnecting both drops the joining edge.
	 */
	readonly removedWithNode: Map<string, Edge | undefined>;
}

type SetEdit = Extract<FlowchartEdit, { op: "set" }>;

// List ends multiply: count what the document and each edit's edges would draw before
function oversizedEdits(
	document: FlowchartDocument,
	edits: readonly FlowchartEdit[],
): FlowchartEditIssue[] {
	return [
		["document.edges", document.edges] as const,
		...edits.flatMap((edit, index) =>
			edit.op === "connect" || edit.op === "disconnect"
				? [[`edits[${index}].edges`, edit.edges] as const]
				: [],
		),
	].flatMap(([path, edges]) => {
		const count = flowchartDocumentPairCount(edges);
		return count > FLOWCHART_MAX_EDGES
			? [
					{
						code: "invalid_edit" as const,
						path,
						message: `${path} names ${count} edges; a flowchart draws at most ${FLOWCHART_MAX_EDGES}.`,
						hint: "Name fewer ids in each list end.",
					},
				]
			: [];
	});
}

function editState(document: FlowchartDocument): Mutable {
	return {
		title: document.title,
		...(document.id === undefined ? {} : { id: document.id }),
		...(document.depicts === undefined ? {} : { depicts: document.depicts }),
		...(document.direction === undefined ? {} : { direction: document.direction }),
		...(document.curved === undefined ? {} : { curved: document.curved }),
		...(document.logos === undefined ? {} : { logos: document.logos }),
		nodes: Object.entries(document.nodes),
		edges: singlePairs(document.edges),
		groups: Object.entries(document.groups ?? {}),
		lanes: Object.entries(document.lanes ?? {}),
	};
}

function hasNode(state: Mutable, id: string): boolean {
	return state.nodes.some(([key]) => key === id);
}

const nodeLabels = (state: Mutable) =>
	state.nodes.map(([id, node]) => [id, flowchartNodeDetails(node).label] as const);

function hasArrowEnd(state: Mutable, id: string): boolean {
	return flowchartArrowEnds(toDocument(state)).some(([known]) => known === id);
}

function unknownNode(session: EditSession, id: string, path: string): void {
	session.issues.push({
		code: "unknown_edit_target",
		path,
		message: `${path} names "${id}", which is no node.`,
		hint: unknownFlowchartIdHint(
			id,
			session.state.nodes.map(([key]) => key),
			"node",
		),
	});
}

function refuseArrowEnd(session: EditSession, reference: string, path: string): void {
	const { problem, hint } = unknownArrowEnd(reference, toDocument(session.state));
	session.issues.push({
		code: "unknown_edit_target",
		path,
		message: `${path} ${problem}`,
		hint,
	});
}

function namesSeveralArrowEnds(state: Mutable, reference: string): boolean {
	if (state.depicts !== "components") return false;
	const found = resolveComponentArrowEnd(reference, toDocument(state));
	return found !== undefined && "sharedBy" in found;
}

function edgeIndex(state: Mutable, source: string, target: string): number {
	return state.edges.findIndex((edge) => edge.source === source && edge.target === target);
}

function resolveIn(
	session: EditSession,
	reference: string,
	path: string,
	declared: Iterable<readonly [string, string?]>,
): string {
	const found = resolveFlowchartReference(reference, declared);
	if (found === undefined || found.by === "id") return reference;
	session.notes.push(
		`${path}: resolved ${JSON.stringify(reference)} to ${found.by === "label" ? "the node labeled it, " : "declared id "}${JSON.stringify(found.id)}.`,
	);
	return found.id;
}

function arrowEndRef(session: EditSession, reference: string, path: string): string {
	const { state } = session;
	if (state.depicts !== "components") return resolveIn(session, reference, path, nodeLabels(state));
	const found = resolveComponentArrowEnd(reference, toDocument(state));
	if (!found || "sharedBy" in found || found.by === "id") return reference;
	const owner = hasNode(state, found.id) ? "node" : "group";
	session.notes.push(
		`${path}: resolved ${JSON.stringify(reference)} to ${found.by === "label" ? `the ${owner} labeled it, ` : "declared id "}${JSON.stringify(found.id)}.`,
	);
	return found.id;
}

function endRef(session: EditSession, end: FlowchartEdgeEnd, path: string): FlowchartEdgeEnd {
	return typeof end === "string"
		? arrowEndRef(session, end, path)
		: end.map((id, at) => arrowEndRef(session, id, `${path}[${at}]`));
}

function edgeRef<E extends readonly [FlowchartEdgeEnd, FlowchartEdgeEnd, ...unknown[]]>(
	session: EditSession,
	edge: E,
	path: string,
): E {
	const [from, to, ...rest] = edge;
	return [
		endRef(session, from, `${path}[0]`),
		endRef(session, to, `${path}[1]`),
		...rest,
	] as unknown as E;
}

function resolvedKeys<V>(
	session: EditSession,
	changes: Readonly<Record<string, V>> | undefined,
	path: string,
	declared: () => Iterable<readonly [string, string?]>,
): Record<string, V> | undefined {
	if (changes === undefined) return undefined;
	const resolved = new Map<string, { key: string; value: V }>();
	for (const [key, value] of Object.entries(changes)) {
		const id = resolveIn(session, key, `${path}.${key}`, declared());
		const earlier = resolved.get(id);
		if (earlier === undefined) {
			resolved.set(id, { key, value });
			continue;
		}
		const merged = mergeChanges(earlier.value, value);
		if (merged === undefined) {
			session.issues.push({
				code: "invalid_edit",
				path: `${path}.${key}`,
				message: `${path}.${key} and ${path}.${earlier.key} both name "${id}" and disagree.`,
				hint: `Write one change for "${id}".`,
			});
			continue;
		}
		resolved.set(id, { key: earlier.key, value: merged as V });
	}
	return Object.fromEntries([...resolved].map(([id, { value }]) => [id, value]));
}

function removeNode(session: EditSession, id: string): void {
	const { state } = session;
	const tree = flowchartGroupTree(toDocument(state));
	const affected = new Set(groupsAround(id, tree));
	const into = state.edges.filter((edge) => edge.target === id);
	const out = state.edges.filter((edge) => edge.source === id);
	const [inEdge] = into;
	const [outEdge] = out;
	let joined: Edge | undefined;
	if (
		into.length === 1 &&
		out.length === 1 &&
		inEdge &&
		outEdge &&
		inEdge.source !== outEdge.target
	) {
		const label = inEdge.label ?? outEdge.label;
		const [source] = ends(inEdge);
		const [, target] = ends(outEdge);
		const nested =
			groupsAround(source, tree).includes(target) || groupsAround(target, tree).includes(source);
		if (!nested && edgeIndex(state, source, target) < 0)
			joined = {
				source,
				target,
				...(label === undefined ? {} : { label }),
				branch: inEdge.label === undefined ? outEdge.branch : inEdge.branch,
			};
	}
	const at = state.edges.findIndex((edge) => edge === inEdge);
	for (const edge of [...into, ...out]) session.removedWithNode.set(pairKey(...ends(edge)), joined);
	state.edges = state.edges.filter((edge) => edge.source !== id && edge.target !== id);
	if (joined) {
		session.bridges.add(joined);
		state.edges.splice(Math.max(0, Math.min(at, state.edges.length)), 0, joined);
	}
	state.nodes = state.nodes.filter(([key]) => key !== id);
	removeNodeFromGroups(state, id, affected);
}

function placeInsertedNode(
	state: Mutable,
	id: string,
	node: FlowchartDocumentNode,
	from: string,
	to: string,
): void {
	const lane = flowchartNodeDetails(state.nodes.find(([key]) => key === from)?.[1] ?? from).lane;
	if (lane !== undefined && flowchartNodeDetails(node).lane === undefined) {
		state.nodes = upsert(state.nodes, id, mergeNode(node, { lane }));
	}
	const tree = flowchartGroupTree(toDocument(state));
	const around = groupsAround(to, tree);
	const shared = groupsAround(from, tree).find((group) => around.includes(group));
	const holder = shared === undefined ? undefined : state.groups.find(([key]) => key === shared);
	if (holder && flowchartNodeDetails(node).group === undefined) {
		if (holder[1].contains === undefined) {
			const current = state.nodes.find(([key]) => key === id)?.[1] ?? node;
			state.nodes = upsert(state.nodes, id, mergeNode(current, { group: holder[0] }));
		} else
			state.groups = upsert(state.groups, holder[0], {
				...holder[1],
				contains: [...holder[1].contains, id],
			});
	}
}

function applyInsert(
	session: EditSession,
	edit: Extract<FlowchartEdit, { op: "insert" }>,
	at: string,
): void {
	const { state, issues } = session;
	const before = issues.length;
	const entries = insertedNodeEntries(edit.node);
	const [entry] = entries;
	if (!entry || entries.length !== 1) {
		issues.push({
			code: "invalid_edit",
			path: `${at}.node`,
			message: `${at}.node must hold exactly one node; it holds ${entries.length}.`,
			hint: 'Insert one node per edit, as { op: "insert", node: { [id]: label }, between: [from, to] }.',
		});
		return;
	}
	const [id, given] = entry;
	const from = arrowEndRef(session, edit.between[0], `${at}.between[0]`);
	const to = arrowEndRef(session, edit.between[1], `${at}.between[1]`);
	const declared = state.nodes.find(([key]) => key === id)?.[1];
	const wired = state.edges.some((edge) => edge.source === id || edge.target === id);
	if (declared !== undefined && wired) {
		issues.push({
			code: "invalid_edit",
			path: `${at}.node.${id}`,
			message: `${at} inserts "${id}", which is already a node in the flow.`,
			hint: "Give the new node an id of its own.",
		});
	}
	if (declared === undefined && given === undefined) {
		issues.push({
			code: "unknown_edit_target",
			path: `${at}.node.id`,
			message: `${at}.node.id names "${id}", which is no node.`,
			hint: `Declare the new node in this insert, its id as the key and its label as the value: node: { ${JSON.stringify(id)}: label }, not node: { id: ${JSON.stringify(id)} }.`,
		});
	}
	if (!hasArrowEnd(state, from)) refuseArrowEnd(session, from, `${at}.between[0]`);
	if (!hasArrowEnd(state, to)) refuseArrowEnd(session, to, `${at}.between[1]`);
	if (issues.length > before) return;
	const node: FlowchartDocumentNode =
		declared === undefined
			? (given as FlowchartDocumentNode)
			: given === undefined
				? declared
				: mergeNode(declared, given);
	const position = edgeIndex(state, from, to);
	if (position < 0) {
		issues.push({
			code: "unknown_edit_target",
			path: `${at}.between`,
			message: `${at} inserts between ${from} → ${to}, but no edge runs from "${from}" to "${to}".`,
			hint: 'Insert into an edge that exists, or add the node with "set" and wire it with "connect".',
		});
		return;
	}
	const old = state.edges[position];
	const label = old?.label;
	const into: Edge = {
		source: from,
		target: id,
		...(label === undefined ? {} : { label }),
		branch: old?.branch ?? session.nextBranch++,
	};
	const onward: Edge = { source: id, target: to, branch: session.nextBranch++ };
	session.added.add(into).add(onward);
	// Splitting a removal's joining edge leaves two joining halves, each dropped if the
	if (old && session.bridges.delete(old)) session.bridges.add(into).add(onward);
	state.edges.splice(position, 1, into, onward);
	state.nodes = upsert(state.nodes, id, node, from);
	placeInsertedNode(state, id, node, from, to);
}

function resolvedSetEdit(session: EditSession, authored: SetEdit, at: string) {
	const { state } = session;
	const groupEntries = () => state.groups.map(([id, group]) => [id, group.label] as const);
	return {
		...authored,
		...(authored.nodes === undefined
			? {}
			: {
					nodes: resolvedKeys(session, authored.nodes, `${at}.nodes`, () => nodeLabels(state)),
				}),
		...(authored.groups === undefined
			? {}
			: { groups: resolvedKeys(session, authored.groups, `${at}.groups`, groupEntries) }),
		...(authored.lanes === undefined
			? {}
			: {
					lanes: resolvedKeys(session, authored.lanes, `${at}.lanes`, () =>
						state.lanes.map(([id, lane]) => [id, lane] as const),
					),
				}),
	};
}

function setNodes(session: EditSession, changes: SetEdit["nodes"] | undefined, at: string): void {
	const { state } = session;
	for (const [id, change] of Object.entries(changes ?? {})) {
		const current = state.nodes.find(([key]) => key === id)?.[1];
		if (change === null) {
			if (current === undefined) unknownNode(session, id, `${at}.nodes.${id}`);
			else removeNode(session, id);
			continue;
		}
		if (current !== undefined) {
			state.nodes = upsert(state.nodes, id, mergeNode(current, change));
			continue;
		}
		const label = typeof change === "string" ? change : change.label;
		if (label === undefined) {
			session.issues.push({
				code: "invalid_edit",
				path: `${at}.nodes.${id}`,
				message: `${at} adds node "${id}" without a label.`,
				hint: `Give the new node its label, as { "${id}": "Label" }, or name an existing node id.`,
			});
			continue;
		}
		state.nodes = upsert(state.nodes, id, mergeNode(label, change));
	}
}

function applySet(session: EditSession, authored: SetEdit, at: string): void {
	const { state } = session;
	const edit = resolvedSetEdit(session, authored, at);
	const originalGroups = new Set(state.groups.map(([id]) => id));
	const removedGroups = new Set(
		Object.entries(edit.groups ?? {})
			.filter(([, value]) => value === null)
			.map(([id]) => id),
	);
	const previousParents =
		removedGroups.size === 0
			? new Map<string, string>()
			: flowchartGroupTree(toDocument(state)).groupParent;
	if (edit.title !== undefined) state.title = edit.title;
	if (edit.depicts !== undefined) state.depicts = edit.depicts;
	if (edit.direction !== undefined) state.direction = edit.direction;
	if (edit.curved !== undefined) state.curved = edit.curved;
	if (edit.logos !== undefined) state.logos = edit.logos;
	setNodes(session, edit.nodes, at);
	// A node removal can already have pruned a group removed by this same set.
	const groupChanges = Object.fromEntries(
		Object.entries(edit.groups ?? {}).filter(
			([id, change]) =>
				change !== null || !originalGroups.has(id) || state.groups.some(([key]) => key === id),
		),
	);
	state.groups = setContainers(state.groups, groupChanges, "group", at, session.issues);
	state.nodes = state.nodes.map(([id, node]) => {
		let group = flowchartNodeDetails(node).group;
		if (group === undefined || !removedGroups.has(group)) return [id, node];
		const seen = new Set<string>();
		while (group !== undefined && removedGroups.has(group) && !seen.has(group)) {
			seen.add(group);
			group = previousParents.get(group);
		}
		return [id, mergeNode(node, { group: group ?? null })];
	});
	state.lanes = setLanes(state.lanes, edit.lanes, at, session.issues);
}

function applyConnect(
	session: EditSession,
	edit: Extract<FlowchartEdit, { op: "connect" }>,
	at: string,
): void {
	const { state } = session;
	edit.edges.forEach((written, edgeIndexAt) => {
		const pairs = singlePairs(
			[edgeRef(session, written, `${at}.edges[${edgeIndexAt}]`)],
			session.nextBranch++,
		);
		const existingBranches = new Map<string, Edge>();
		for (const pair of pairs) {
			const branch = state.edges.find(
				(edge) =>
					edge.source === pair.source && branchLabelKey(edge.label) === branchLabelKey(pair.label),
			);
			if (branch) existingBranches.set(pair.source, branch);
		}
		for (const pair of pairs) {
			const branch = existingBranches.get(pair.source);
			const edge = branch
				? {
						...pair,
						branch: branch.branch,
						...(branch.label === undefined ? {} : { label: branch.label }),
					}
				: pair;
			const [source, target] = ends(edge);
			let ok = true;
			for (const [id, side] of [
				[source, 0],
				[target, 1],
			] as const) {
				if (hasArrowEnd(state, id)) continue;
				ok = false;
				refuseArrowEnd(session, id, `${at}.edges[${edgeIndexAt}][${side}]`);
			}
			if (!ok) continue;
			const existing = edgeIndex(state, source, target);
			session.added.add(edge);
			if (existing >= 0) state.edges[existing] = edge;
			else state.edges.push(edge);
		}
	});
}

function dropUnwantedBridge(session: EditSession, removed: string): void {
	const { state } = session;
	const bridge = session.removedWithNode.get(removed);
	session.removedWithNode.set(removed, undefined);
	if (!bridge || [...session.removedWithNode.values()].includes(bridge)) return;
	if (session.bridges.delete(bridge)) state.edges = state.edges.filter((edge) => edge !== bridge);
}

function applyDisconnect(
	session: EditSession,
	edit: Extract<FlowchartEdit, { op: "disconnect" }>,
	at: string,
): void {
	const { state } = session;
	edit.edges.forEach((written, edgeIndexAt) => {
		const [from, to] = edgeRef(session, written, `${at}.edges[${edgeIndexAt}]`);
		for (const source of flowchartEdgeEndIds(from)) {
			for (const target of flowchartEdgeEndIds(to)) {
				const existing = edgeIndex(state, source, target);
				if (existing < 0) {
					const removed = pairKey(source, target);
					if (session.removedWithNode.has(removed)) {
						dropUnwantedBridge(session, removed);
						continue;
					}
					const unclear = ([source, target] as const).flatMap((end, side) =>
						namesSeveralArrowEnds(state, end) ? [[end, side] as const] : [],
					);
					for (const [end, side] of unclear)
						refuseArrowEnd(session, end, `${at}.edges[${edgeIndexAt}][${side}]`);
					if (unclear.length > 0) continue;
					session.issues.push({
						code: "unknown_edit_target",
						path: `${at}.edges[${edgeIndexAt}]`,
						message: `${at} removes ${source} → ${target}, but no such edge exists.`,
						hint: `Edges from "${source}": ${
							state.edges
								.filter((edge) => edge.source === source)
								.map((edge) => `${source} → ${edge.target}`)
								.join(", ") || "none"
						}.`,
					});
					continue;
				}
				state.edges.splice(existing, 1);
			}
		}
	});
}

// An edit's own edge replaces a removal's joining edge only on the same branch; another branch
// reaching the target keeps it, so no branch is lost.
function dropReplacedBridges(session: EditSession): void {
	const { state } = session;
	for (const bridge of session.bridges) {
		if (!state.edges.includes(bridge)) continue;
		const starts = state.edges.filter(
			(edge) =>
				edge !== bridge &&
				edge.source === bridge.source &&
				session.added.has(edge) &&
				branchLabelKey(edge.label) === branchLabelKey(bridge.label),
		);
		const seen = new Set<string>([bridge.source]);
		const queue = starts.map((edge) => edge.target);
		let replaced = queue.includes(bridge.target);
		while (queue.length > 0 && !replaced) {
			const node = queue.shift() ?? "";
			if (seen.has(node)) continue;
			seen.add(node);
			for (const edge of state.edges) {
				if (edge === bridge || edge.source !== node) continue;
				if (edge.target === bridge.target) {
					replaced = true;
					break;
				}
				queue.push(edge.target);
			}
		}
		if (replaced) state.edges = state.edges.filter((edge) => edge !== bridge);
	}
}

function dedupeEdges(state: Mutable): void {
	const seen = new Set<string>();
	state.edges = state.edges.filter((edge) => {
		const key = pairKey(...ends(edge));
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

function dropArrowsOfRemovedGroups(state: Mutable, document: FlowchartDocument): void {
	const removed = new Set(
		Object.keys(document.groups ?? {}).filter(
			(id) => !hasNode(state, id) && !state.groups.some(([key]) => key === id),
		),
	);
	state.edges = state.edges.filter((edge) => !ends(edge).some((id) => removed.has(id)));
}

// The result is unchecked: build it as any other document to learn whether it holds together.
export function applyFlowchartEdits(
	document: FlowchartDocument,
	edits: readonly FlowchartEdit[],
): FlowchartEditResult {
	const oversized = oversizedEdits(document, edits);
	if (oversized.length > 0) return { ok: false, issues: oversized };
	const session: EditSession = {
		state: editState(document),
		nextBranch: document.edges.length,
		issues: [],
		notes: [],
		bridges: new Set(),
		added: new Set(),
		removedWithNode: new Map(),
	};
	edits.forEach((edit, index) => {
		const at = `edits[${index}]`;
		switch (edit.op) {
			case "insert":
				return applyInsert(session, edit, at);
			case "set":
				return applySet(session, edit, at);
			case "connect":
				return applyConnect(session, edit, at);
			case "disconnect":
				return applyDisconnect(session, edit, at);
		}
	});
	if (session.issues.length > 0) return { ok: false, issues: session.issues };
	dropArrowsOfRemovedGroups(session.state, document);
	dropReplacedBridges(session);
	dedupeEdges(session.state);
	return { ok: true, document: toDocument(session.state), notes: session.notes };
}

export const decodeFlowchartEdits = Schema.decodeUnknownResult(FlowchartEditsSchema, {
	errors: "all",
});
