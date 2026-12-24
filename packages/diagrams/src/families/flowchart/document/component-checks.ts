import {
	type FlowchartDiagram,
	type FlowchartNodeKind,
	type FlowchartValidationIssue,
} from "./diagram-schemas";

type Link = Pick<FlowchartDiagram["edges"][number], "source" | "target">;

export interface GroupMembership {
	readonly nodeGroup: ReadonlyMap<string, string>;
	readonly groupParent: ReadonlyMap<string, string>;
}

export function diagramGroupMembership(diagram: FlowchartDiagram): GroupMembership {
	return {
		nodeGroup: new Map(diagram.nodes.flatMap(({ id, group }) => (group ? [[id, group]] : []))),
		groupParent: new Map(
			(diagram.groups ?? []).flatMap(({ id, parent }) => (parent ? [[id, parent]] : [])),
		),
	};
}

/** Every group around a node or a group, the innermost first. */
export function groupsAround(id: string, { nodeGroup, groupParent }: GroupMembership): string[] {
	const around: string[] = [];
	for (
		let group = nodeGroup.get(id) ?? groupParent.get(id);
		group !== undefined && !around.includes(group);
		group = groupParent.get(group)
	)
		around.push(group);
	return around;
}

export const GROUP_AND_ITS_PART_HINT =
	"Connect the group to something outside it, or connect two parts inside it.";

/** The group and the part when a link joins a group to something inside it, at any depth. */
export function groupAndItsPart(
	{ source, target }: Link,
	nodeIds: ReadonlySet<string>,
	membership: GroupMembership,
): readonly [group: string, part: string] | undefined {
	return (
		[
			[source, target],
			[target, source],
		] as const
	).find(([group, part]) => !nodeIds.has(group) && groupsAround(part, membership).includes(group));
}

function neighborsByEnd(links: readonly Link[]): Map<string, string[]> {
	const neighbors = new Map<string, string[]>();
	for (const { source, target } of links) {
		neighbors.set(source, [...(neighbors.get(source) ?? []), target]);
		neighbors.set(target, [...(neighbors.get(target) ?? []), source]);
	}
	return neighbors;
}

/** What arrows join. An arrow that ends on a group also joins the components that group holds directly. */
function linkedSets(
	componentIds: readonly string[],
	links: readonly Link[],
	{ nodeGroup }: GroupMembership,
): ReadonlySet<string>[] {
	const components = new Set(componentIds);
	const ends = new Set(links.flatMap(({ source, target }) => [source, target]));
	const heldByEnds = componentIds.flatMap((id) => {
		const group = nodeGroup.get(id);
		return group !== undefined && ends.has(group) && !components.has(group)
			? [{ source: group, target: id }]
			: [];
	});
	const neighbors = neighborsByEnd([...links, ...heldByEnds]);
	const sets: Set<string>[] = [];
	for (const start of neighbors.keys()) {
		if (sets.some((set) => set.has(start))) continue;
		const set = new Set([start]);
		for (const id of set) for (const neighbor of neighbors.get(id) ?? []) set.add(neighbor);
		sets.push(set);
	}
	return sets;
}

/**
 * The set reaches every group around what it links. It places what reached groups hold directly: a
 * component without arrows, or another set spread over two groups or more, since inside one group
 * that set is a drawing of its own. What it places reaches nothing further.
 */
function componentsNotPlaced(
	placing: ReadonlySet<string>,
	sets: readonly ReadonlySet<string>[],
	componentIds: readonly string[],
	membership: GroupMembership,
): ReadonlySet<string> {
	const components = new Set(componentIds);
	const reached = new Set([...placing].flatMap((id) => [id, ...groupsAround(id, membership)]));
	const groupItCountsBy = (id: string) => (components.has(id) ? membership.nodeGroup.get(id) : id);
	const isReached = (id: string) => reached.has(groupItCountsBy(id) ?? "");
	const isPlaced = (set: ReadonlySet<string>) =>
		set === placing ||
		([...set].every(isReached) && new Set([...set].map(groupItCountsBy)).size > 1);
	return new Set(
		componentIds.filter((id) => {
			const own = sets.find((set) => set.has(id));
			return own ? !isPlaced(own) : !isReached(id);
		}),
	);
}

/**
 * The components that keep a drawing from being connected: none when some linked set places all the
 * others, else those the largest set does not place. The order of the input never matters.
 */
export function unjoinedComponents(
	componentIds: readonly string[],
	links: readonly Link[],
	membership: GroupMembership,
): ReadonlySet<string> {
	const sets = linkedSets(componentIds, links, membership);
	const size = (set: ReadonlySet<string>) => componentIds.filter((id) => set.has(id)).length;
	const smallestId = (set: ReadonlySet<string>) =>
		[...set].reduce((smallest, id) => (id < smallest ? id : smallest));
	const notPlaced = sets
		.toSorted(
			(left, right) => size(right) - size(left) || (smallestId(left) < smallestId(right) ? -1 : 1),
		)
		.map((set) => componentsNotPlaced(set, sets, componentIds, membership));
	return notPlaced.find((ids) => ids.size === 0) ?? notPlaced[0] ?? new Set(componentIds);
}

export function checkComponents(
	components: readonly { readonly id: string; readonly role: FlowchartNodeKind }[],
	links: readonly Link[],
	membership: GroupMembership,
	issues: FlowchartValidationIssue[],
): void {
	for (const { id, role } of components) {
		if (role === "process") continue;
		issues.push({
			code: "workflow_role_in_components",
			ref: { kind: "node", id, path: `nodes.${id}` },
			message: `Node "${id}" is a ${role}, but the flowchart depicts components.`,
			hint: "Name the component without a question or a diamond shape, or remove depicts to draw a workflow.",
		});
	}
	const linkedIds = new Set(links.flatMap(({ source, target }) => [source, target]));
	const unjoined = unjoinedComponents(
		components.map(({ id }) => id),
		links,
		membership,
	);
	for (const id of unjoined) {
		const linked = linkedIds.has(id);
		issues.push({
			code: linked ? "unreachable_node" : "isolated_node",
			ref: { kind: "node", id, path: `nodes.${id}` },
			message: linked
				? `Component "${id}" is not connected to the other components.`
				: `Component "${id}" has no edges.`,
			hint: "Connect it to a component it communicates with, or remove it.",
		});
	}
}
