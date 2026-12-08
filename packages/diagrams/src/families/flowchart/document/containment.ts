import {
	FLOWCHART_MAX_GROUP_DEPTH,
	FLOWCHART_MAX_GROUPS,
	FLOWCHART_MAX_LANES,
	type FlowchartValidationIssue,
} from "./diagram-schemas";
import { quoted, unknownFlowchartIdHint } from "./document-ids";
import {
	flowchartNodeDetails,
	type FlowchartDocument,
	type FlowchartDocumentGroup,
} from "./document-schemas";

/** A container tree read from what each container lists. */
interface Containment {
	/** Node id → innermost group id. */
	readonly nodeGroup: ReadonlyMap<string, string>;
	/** Group id → the group it sits in. */
	readonly groupParent: ReadonlyMap<string, string>;
	/** Node id → lane id. */
	readonly nodeLane: ReadonlyMap<string, string>;
}

interface GroupTree {
	nodeGroup: Map<string, string>;
	groupParent: Map<string, string>;
}

interface GroupListings {
	readonly listedGroups: Map<string, string[]>;
	readonly nodeListers: Map<string, string[]>;
	readonly groupListers: Map<string, string[]>;
}

interface GroupNesting extends GroupListings, GroupTree {
	readonly groups: readonly (readonly [string, FlowchartDocumentGroup])[];
	readonly groupIds: ReadonlySet<string>;
	readonly order: ReadonlyMap<string, number>;
	readonly namedGroups: readonly (readonly [string, string])[];
	readonly insideGroups: Map<string, Set<string>>;
	readonly insideNodes: Map<string, Set<string>>;
	readonly issues: FlowchartValidationIssue[];
}

function namedNodeGroups(document: FlowchartDocument): (readonly [string, string])[] {
	return Object.entries(document.nodes).flatMap(([id, node]) => {
		const group = flowchartNodeDetails(node).group;
		return group === undefined ? [] : [[id, group] as const];
	});
}

function checkNamedGroups(
	namedGroups: readonly (readonly [string, string])[],
	groupIds: ReadonlySet<string>,
	issues: FlowchartValidationIssue[],
): void {
	for (const [id, group] of namedGroups) {
		if (groupIds.has(group)) continue;
		issues.push({
			code: "unknown_node_group",
			ref: { kind: "node", id, path: `nodes.${id}.group` },
			message: `Node "${id}" names undeclared group "${group}".`,
			hint: unknownFlowchartIdHint(group, groupIds, "group"),
		});
	}
}

function readListings(
	groups: readonly (readonly [string, FlowchartDocumentGroup])[],
	groupIds: ReadonlySet<string>,
	nodeIds: ReadonlySet<string>,
	issues: FlowchartValidationIssue[],
): GroupListings {
	const listedGroups = new Map<string, string[]>();
	const nodeListers = new Map<string, string[]>();
	const groupListers = new Map<string, string[]>();
	for (const [id, group] of groups) {
		const listed: string[] = [];
		(group.contains ?? []).forEach((member, index) => {
			const path = `groups.${id}.contains[${index}]`;
			if (member === id) {
				issues.push({
					code: "group_cycle",
					ref: { kind: "group", id, path },
					message: `Group "${id}" lists itself.`,
					hint: "List only the nodes and groups inside it.",
				});
			} else if (groupIds.has(member)) {
				listed.push(member);
				groupListers.set(member, [...(groupListers.get(member) ?? []), id]);
			} else if (nodeIds.has(member)) {
				nodeListers.set(member, [...(nodeListers.get(member) ?? []), id]);
			} else {
				issues.push({
					code: "unknown_member",
					ref: { kind: "group", id, path },
					message: `Group "${id}" lists "${member}", which is no node or group.`,
					hint: unknownFlowchartIdHint(member, [...nodeIds, ...groupIds], "node or group"),
				});
			}
		});
		listedGroups.set(id, listed);
	}
	return { listedGroups, nodeListers, groupListers };
}

// Node pointers contribute membership before any parent is inferred, exactly
// as another member in the group's contains list would.
function addNamedMembers(
	listings: GroupListings,
	namedGroups: readonly (readonly [string, string])[],
	groupIds: ReadonlySet<string>,
): void {
	for (const [id, group] of namedGroups) {
		if (groupIds.has(group))
			listings.nodeListers.set(id, [...new Set([...(listings.nodeListers.get(id) ?? []), group])]);
	}
}

function groupsListedInsideThemselves(
	groups: readonly (readonly [string, FlowchartDocumentGroup])[],
	listedGroups: ReadonlyMap<string, readonly string[]>,
): Set<string> {
	const visiting = new Set<string>();
	const done = new Set<string>();
	const cyclic = new Set<string>();
	const visit = (id: string, path: string[]) => {
		if (done.has(id)) return;
		if (visiting.has(id)) {
			const loop = path.slice(path.indexOf(id));
			for (const member of loop) cyclic.add(member);
			return;
		}
		visiting.add(id);
		for (const child of listedGroups.get(id) ?? []) visit(child, [...path, child]);
		visiting.delete(id);
		done.add(id);
	};
	for (const [id] of groups) visit(id, [id]);
	return cyclic;
}

function groupContents(
	groups: readonly (readonly [string, FlowchartDocumentGroup])[],
	listings: GroupListings,
): Pick<GroupNesting, "insideGroups" | "insideNodes"> {
	const insideGroups = new Map<string, Set<string>>();
	const insideNodes = new Map<string, Set<string>>();
	const collect = (id: string): void => {
		if (insideGroups.has(id)) return;
		const groupsInside = new Set<string>();
		const nodesInside = new Set<string>();
		for (const child of listings.listedGroups.get(id) ?? []) {
			collect(child);
			groupsInside.add(child);
			for (const nested of insideGroups.get(child) ?? []) groupsInside.add(nested);
			for (const node of insideNodes.get(child) ?? []) nodesInside.add(node);
		}
		for (const [node, listers] of listings.nodeListers)
			if (listers.includes(id)) nodesInside.add(node);
		insideGroups.set(id, groupsInside);
		insideNodes.set(id, nodesInside);
	};
	for (const [id] of groups) collect(id);
	return { insideGroups, insideNodes };
}

function holds(nesting: GroupNesting, outer: string, inner: string): boolean {
	return nesting.insideGroups.get(outer)?.has(inner) === true;
}

// The innermost of several containers, if they nest; else undefined.
function innermost(nesting: GroupNesting, candidates: readonly string[]): string | undefined {
	return candidates.find((candidate) =>
		candidates.every((other) => other === candidate || holds(nesting, other, candidate)),
	);
}

// Ancestors through the parents derived so far.
function ancestors(groupParent: ReadonlyMap<string, string>, id: string): string[] {
	const chain: string[] = [];
	let parent = groupParent.get(id);
	while (parent !== undefined && !chain.includes(parent)) {
		chain.push(parent);
		parent = groupParent.get(parent);
	}
	return chain;
}

// A group listed by several: the innermost of them.
function listedParents(nesting: GroupNesting): void {
	for (const [id] of nesting.groups) {
		const listers = nesting.groupListers.get(id) ?? [];
		if (listers.length > 0) {
			const parent = innermost(nesting, listers);
			if (parent === undefined) {
				nesting.issues.push({
					code: "overlapping_containers",
					ref: { kind: "group", id, path: `groups.${id}` },
					message: `Group "${id}" is listed by ${quoted(listers)}, which do not nest.`,
					hint: "List the group in the one group that holds it, or list one of those groups inside the other.",
				});
			} else {
				nesting.groupParent.set(id, parent);
			}
		}
	}
}

// A group nobody lists sits inside the smallest group holding every node it holds, which reads
// "corp: [staff, erp]" inside "dc: [staff, erp, oracle]"; equal groups nest in the order written.
function inferredParents(nesting: GroupNesting): void {
	const { groups, insideNodes, order, groupParent } = nesting;
	for (const [id] of groups) {
		if (groupParent.has(id) || (nesting.groupListers.get(id)?.length ?? 0) > 0) continue;
		const nodes = insideNodes.get(id) ?? new Set<string>();
		if (nodes.size === 0) continue;
		const candidates = groups
			.map(([other]) => other)
			.filter((other) => {
				// Never under a group already inside this one, listed or inferred.
				if (other === id || holds(nesting, id, other) || ancestors(groupParent, other).includes(id))
					return false;
				const outer = insideNodes.get(other) ?? new Set<string>();
				if (![...nodes].every((node) => outer.has(node))) return false;
				return outer.size > nodes.size || (order.get(other) ?? 0) < (order.get(id) ?? 0);
			});
		const smallest = candidates.sort(
			(left, right) =>
				(insideNodes.get(left)?.size ?? 0) - (insideNodes.get(right)?.size ?? 0) ||
				(order.get(right) ?? 0) - (order.get(left) ?? 0),
		)[0];
		if (smallest !== undefined) groupParent.set(id, smallest);
	}
}

// Whatever was listed or inferred, the parents form a tree: walks up a group's
// ancestors always end.
function parentsFormTree(nesting: GroupNesting): boolean {
	for (const [id] of nesting.groups) {
		const seen = new Set([id]);
		for (
			let parent = nesting.groupParent.get(id);
			parent !== undefined;
			parent = nesting.groupParent.get(parent)
		) {
			if (!seen.has(parent)) {
				seen.add(parent);
				continue;
			}
			nesting.issues.push({
				code: "group_cycle",
				ref: { kind: "group", id, path: `groups.${id}` },
				message: `Group "${id}" ends up inside itself.`,
				hint: "A group lists the groups inside it; never one that holds it.",
			});
			return false;
		}
	}
	return true;
}

function listedNodeGroups(nesting: GroupNesting): void {
	for (const [node, listers] of nesting.nodeListers) {
		const inner = listers.find((candidate) =>
			listers.every(
				(other) => other === candidate || ancestors(nesting.groupParent, candidate).includes(other),
			),
		);
		if (inner === undefined) {
			nesting.issues.push({
				code: "overlapping_containers",
				ref: {
					kind: "node",
					id: node,
					path: nesting.namedGroups.some(([id]) => id === node) ? `nodes.${node}.group` : "groups",
				},
				message: `Node "${node}" is listed by groups ${quoted(listers)}, which do not nest.`,
				hint: "List the node in the one group that holds it, or list one of those groups inside the other.",
			});
		} else {
			nesting.nodeGroup.set(node, inner);
		}
	}
}

function checkGroupLimits(nesting: GroupNesting): void {
	let deepest = 0;
	for (const [id] of nesting.groups)
		deepest = Math.max(deepest, ancestors(nesting.groupParent, id).length + 1);
	if (deepest > FLOWCHART_MAX_GROUP_DEPTH) {
		nesting.issues.push({
			code: "flowchart_too_large",
			ref: { kind: "diagram", path: "groups" },
			message: `Groups nest ${deepest} deep; the supported maximum is ${FLOWCHART_MAX_GROUP_DEPTH}.`,
			hint: "Drop an intermediate zone, or merge a zone into the one around it.",
		});
	}
	if (nesting.groups.length > FLOWCHART_MAX_GROUPS) {
		nesting.issues.push({
			code: "flowchart_too_large",
			ref: { kind: "diagram", path: "groups" },
			message: `Flowchart has ${nesting.groups.length} groups; the supported maximum is ${FLOWCHART_MAX_GROUPS}.`,
			hint: "Merge related groups or leave minor steps ungrouped.",
		});
	}
}

// A node names its innermost group. A contains list may also name it in that
// group or an ancestor, but must not assign it to a different direct owner.
function namedNodeGroupsWin(nesting: GroupNesting): void {
	for (const [id, group] of nesting.namedGroups) {
		if (!nesting.groupIds.has(group)) continue;
		const listed = nesting.nodeGroup.get(id);
		if (
			listed !== undefined &&
			listed !== group &&
			!ancestors(nesting.groupParent, group).includes(listed)
		) {
			nesting.issues.push({
				code: "overlapping_containers",
				ref: { kind: "node", id, path: `nodes.${id}.group` },
				message: `Node "${id}" names group "${group}", but contains places it in "${listed}".`,
				hint: `Use the same innermost group in both forms, or remove the conflicting contains membership.`,
			});
		} else nesting.nodeGroup.set(id, group);
	}
}

function checkEmptyGroups(nesting: GroupNesting): void {
	const used = new Set<string>();
	for (const group of nesting.nodeGroup.values()) {
		used.add(group);
		for (const parent of ancestors(nesting.groupParent, group)) used.add(parent);
	}
	for (const [id, group] of nesting.groups) {
		if (!group.contains?.length && !used.has(id))
			nesting.issues.push({
				code: "empty_group",
				ref: { kind: "group", id, path: `groups.${id}` },
				message: `Group "${id}" contains no nodes.`,
				hint: "Assign its nodes with group or contains, or remove the group.",
			});
	}
}

function groupContainment(
	document: FlowchartDocument,
	nodeIds: ReadonlySet<string>,
	issues: FlowchartValidationIssue[],
): GroupTree {
	const groups = Object.entries(document.groups ?? {});
	const groupIds = new Set(groups.map(([id]) => id));
	const nodeGroup = new Map<string, string>();
	const groupParent = new Map<string, string>();
	const namedGroups = namedNodeGroups(document);
	checkNamedGroups(namedGroups, groupIds, issues);
	if (groups.length === 0) return { nodeGroup, groupParent };

	const listings = readListings(groups, groupIds, nodeIds, issues);
	addNamedMembers(listings, namedGroups, groupIds);
	const cyclic = groupsListedInsideThemselves(groups, listings.listedGroups);
	for (const id of cyclic) {
		issues.push({
			code: "group_cycle",
			ref: { kind: "group", id, path: `groups.${id}.contains` },
			message: `Group "${id}" ends up inside itself through what the groups list.`,
			hint: "A group lists the groups inside it; never one that holds it.",
		});
	}
	if (cyclic.size > 0) return { nodeGroup, groupParent };

	const nesting: GroupNesting = {
		groups,
		groupIds,
		order: new Map(groups.map(([id], index) => [id, index])),
		namedGroups,
		...listings,
		...groupContents(groups, listings),
		nodeGroup,
		groupParent,
		issues,
	};
	listedParents(nesting);
	inferredParents(nesting);
	if (!parentsFormTree(nesting)) return { nodeGroup, groupParent: new Map() };
	listedNodeGroups(nesting);
	checkGroupLimits(nesting);
	namedNodeGroupsWin(nesting);
	checkEmptyGroups(nesting);
	return { nodeGroup, groupParent };
}

/** The group each node sits in and the group each group sits in, as a build derives them. */
export function flowchartGroupTree(document: FlowchartDocument): {
	readonly nodeGroup: ReadonlyMap<string, string>;
	readonly groupParent: ReadonlyMap<string, string>;
} {
	return groupContainment(document, new Set(Object.keys(document.nodes)), []);
}

function laneContainment(
	document: FlowchartDocument,
	nodeIds: readonly string[],
	issues: FlowchartValidationIssue[],
): Map<string, string> {
	const lanes = Object.entries(document.lanes ?? {});
	const nodeLane = new Map<string, string>();
	if (lanes.length === 0) {
		for (const node of nodeIds) {
			const lane = flowchartNodeDetails(document.nodes[node] ?? node).lane;
			if (lane === undefined) continue;
			issues.push({
				code: "unknown_node_lane",
				ref: { kind: "node", id: node, path: `nodes.${node}.lane` },
				message: `Node "${node}" names lane "${lane}", but the flowchart declares no lanes.`,
				hint: `Declare lanes: { "${lane}": "Label" }, or remove the node's lane.`,
			});
		}
		return nodeLane;
	}
	if (lanes.length > FLOWCHART_MAX_LANES) {
		issues.push({
			code: "flowchart_too_large",
			ref: { kind: "diagram", path: "lanes" },
			message: `Flowchart has ${lanes.length} lanes; the supported maximum is ${FLOWCHART_MAX_LANES}.`,
			hint: "Merge related actors into one lane.",
		});
	}
	if (Object.keys(document.groups ?? {}).length > 0) {
		issues.push({
			code: "lanes_with_groups",
			ref: { kind: "diagram", path: "groups" },
			message: "A flowchart with lanes cannot also declare groups.",
			hint: "Keep the lanes for the actors and remove groups.",
		});
	}
	const laneIds = lanes.map(([id]) => id);
	const declared = new Set(laneIds);
	for (const node of nodeIds) {
		const lane = flowchartNodeDetails(document.nodes[node] ?? node).lane;
		const path = `nodes.${node}.lane`;
		if (lane === undefined) {
			issues.push({
				code: "node_without_lane",
				ref: { kind: "node", id: node, path },
				message: `Node "${node}" names no lane.`,
				hint: `Set its lane to whoever does it (${quoted(laneIds)}).`,
			});
		} else if (!declared.has(lane)) {
			issues.push({
				code: "unknown_node_lane",
				ref: { kind: "node", id: node, path },
				message: `Node "${node}" names lane "${lane}", which is not declared.`,
				hint: unknownFlowchartIdHint(lane, laneIds, "lane"),
			});
		} else {
			nodeLane.set(node, lane);
		}
	}
	return nodeLane;
}

export function containment(
	document: FlowchartDocument,
	nodeIds: readonly string[],
	issues: FlowchartValidationIssue[],
): Containment {
	const { nodeGroup, groupParent } = groupContainment(document, new Set(nodeIds), issues);
	const nodeLane = laneContainment(document, nodeIds, issues);
	return { nodeGroup, groupParent, nodeLane };
}
