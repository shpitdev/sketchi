import type { NamedPart } from "@sketchi/diagrams/build/written-parts";
import type {
	FlowchartDocument,
	FlowchartDocumentNode,
} from "@sketchi/diagrams/families/flowchart/document/document-schemas";

export interface DiagramChange {
	readonly kind: "added" | "removed" | "changed";
	readonly text: string;
}

const added = (text: string): DiagramChange => ({ kind: "added", text });
const removed = (text: string): DiagramChange => ({ kind: "removed", text });
const changed = (text: string): DiagramChange => ({ kind: "changed", text });

const detailsOf = (node: FlowchartDocumentNode) =>
	typeof node === "string" ? { label: node } : node;

function containerNames({ groups = {}, lanes = {}, nodes }: FlowchartDocument) {
	return new Map(
		Object.entries(nodes).map(([id, node]) => {
			const { group, lane } = detailsOf(node);
			const owner = group ?? Object.keys(groups).find((key) => groups[key]?.contains?.includes(id));
			const name = owner === undefined ? undefined : groups[owner]?.label;
			return [id, name ?? (lane === undefined ? undefined : lanes[lane])] as const;
		}),
	);
}

function arrowLabels({ edges }: FlowchartDocument) {
	return new Map(
		edges.flatMap(([from, to, label]) =>
			[from]
				.flat()
				.flatMap((source) =>
					[to]
						.flat()
						.map((target) => [`${source}\u0000${target}`, { source, target, label }] as const),
				),
		),
	);
}

function nodeChange(
	before: FlowchartDocumentNode,
	after: FlowchartDocumentNode,
): DiagramChange | undefined {
	const [old, now] = [detailsOf(before), detailsOf(after)];
	if (old.label !== now.label) return changed(`${old.label} is now ${now.label}`);
	if (old.color !== now.color)
		return changed(
			now.color ? `${now.label} is now ${now.color}` : `${now.label} is back to plain`,
		);
	const drawnAs = ({ icon, note, shape, requestedShape }: typeof now) =>
		JSON.stringify([icon, note, shape, requestedShape]);
	return drawnAs(old) === drawnAs(now) ? undefined : changed(now.label);
}

/** What a reader would notice between two saved flowcharts. */
export function flowchartChanges(
	before: FlowchartDocument,
	after: FlowchartDocument,
): readonly DiagramChange[] {
	const [oldPlaces, places] = [containerNames(before), containerNames(after)];
	const [oldArrows, arrows] = [arrowLabels(before), arrowLabels(after)];
	const nameIn = ({ nodes }: FlowchartDocument, id: string) => {
		const node = nodes[id];
		return node === undefined ? id : detailsOf(node).label;
	};
	const arrowText = (document: FlowchartDocument, arrow: { source: string; target: string }) =>
		`${nameIn(document, arrow.source)} → ${nameIn(document, arrow.target)}`;
	const groupNames = ({ groups = {}, lanes = {} }: FlowchartDocument) =>
		new Map([
			...Object.entries(groups).map(([id, { label }]) => [`group ${id}`, label] as const),
			...Object.entries(lanes).map(([id, label]) => [`lane ${id}`, label] as const),
		]);
	const [oldGroups, groups] = [groupNames(before), groupNames(after)];
	return [
		...(before.title === after.title ? [] : [changed(`Title is now ${after.title}`)]),
		...(before.direction === after.direction
			? []
			: [changed(after.direction === "LR" ? "Runs left to right" : "Runs top to bottom")]),
		...(Boolean(before.curved) === Boolean(after.curved)
			? []
			: [changed(after.curved ? "Arrows are curved" : "Arrows are no longer curved")]),
		...(Boolean(before.logos) === Boolean(after.logos)
			? []
			: [changed(after.logos ? "Logos are shown" : "Logos are gone")]),
		...Object.keys(after.nodes)
			.filter((id) => !Object.hasOwn(before.nodes, id))
			.map((id) => added(nameIn(after, id))),
		...Object.keys(before.nodes)
			.filter((id) => !Object.hasOwn(after.nodes, id))
			.map((id) => removed(nameIn(before, id))),
		...Object.entries(after.nodes).flatMap(([id, node]) => {
			const old = before.nodes[id];
			if (old === undefined) return [];
			const place = places.get(id);
			const change = nodeChange(old, node);
			return [
				...(change ? [change] : []),
				...(oldPlaces.get(id) === place
					? []
					: [
							changed(
								place
									? `${nameIn(after, id)} is now in ${place}`
									: `${nameIn(after, id)} moved out of ${oldPlaces.get(id)}`,
							),
						]),
			];
		}),
		...[...groups].flatMap(([id, label]) => {
			const old = oldGroups.get(id);
			if (old === undefined) return [added(label)];
			return old === label ? [] : [changed(`${old} is now ${label}`)];
		}),
		...[...oldGroups].flatMap(([id, label]) => (groups.has(id) ? [] : [removed(label)])),
		...[...arrows].flatMap(([key, arrow]) => {
			const old = oldArrows.get(key);
			if (!old) return [added(arrowText(after, arrow))];
			if ((old.label ?? "") === (arrow.label ?? "")) return [];
			return [
				changed(
					`${arrowText(after, arrow)} ${arrow.label ? `says “${arrow.label}”` : "has no label"}`,
				),
			];
		}),
		// An arrow that lost an end went with it, and the part's own line already says so.
		...[...oldArrows].flatMap(([key, arrow]) =>
			arrows.has(key) ||
			!Object.hasOwn(after.nodes, arrow.source) ||
			!Object.hasOwn(after.nodes, arrow.target)
				? []
				: [removed(arrowText(before, arrow))],
		),
	];
}

/** For a diagram type that is compared part by part, without knowing what each field means. */
export function partChanges(
	before: readonly NamedPart[],
	after: readonly NamedPart[],
): readonly DiagramChange[] {
	const written = (parts: readonly NamedPart[]) =>
		new Map(parts.map(({ name, part }) => [name, JSON.stringify(part)]));
	const [old, now] = [written(before), written(after)];
	return [
		...[...now.keys()].filter((name) => !old.has(name)).map(added),
		...[...old.keys()].filter((name) => !now.has(name)).map(removed),
		...[...now]
			.filter(([name, part]) => old.has(name) && old.get(name) !== part)
			.map(([name]) => changed(name)),
	];
}
