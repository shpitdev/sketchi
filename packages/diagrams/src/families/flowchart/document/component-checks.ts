import { type FlowchartNodeKind, type FlowchartValidationIssue } from "./diagram-schemas";

export function checkComponents(
	components: readonly { readonly id: string; readonly role: FlowchartNodeKind }[],
	links: readonly { readonly source: string; readonly target: string }[],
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
	const neighbors = new Map<string, string[]>();
	for (const { source, target } of links) {
		neighbors.set(source, [...(neighbors.get(source) ?? []), target]);
		neighbors.set(target, [...(neighbors.get(target) ?? []), source]);
	}
	const connected = new Set(
		components
			.filter(({ id }) => neighbors.has(id))
			.slice(0, 1)
			.map(({ id }) => id),
	);
	for (const id of connected)
		for (const neighbor of neighbors.get(id) ?? []) connected.add(neighbor);
	for (const { id } of components) {
		if (connected.has(id)) continue;
		const linked = neighbors.has(id);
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
