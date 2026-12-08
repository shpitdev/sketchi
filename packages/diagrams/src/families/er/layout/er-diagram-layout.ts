import { type OptionalRing, type RelationshipRoute, placeOptionalRings } from "./optional-rings";
import { type Link } from "./relationship-ends";
import { type PlacedTable, type Table, placeTable } from "./table-boxes";

export interface ErDiagramLayout {
	readonly tables: readonly PlacedTable[];
	readonly rings: readonly OptionalRing[];
}

export function layoutErDiagram(
	entityIds: readonly string[],
	tables: ReadonlyMap<string, Table>,
	frames: ReadonlyMap<string, { readonly x: number; readonly y: number }>,
	routes: readonly RelationshipRoute[],
	links: readonly Link[],
): ErDiagramLayout {
	const linkById = new Map(links.map((link) => [link.relationship.id, link]));
	return {
		tables: entityIds.map((id) => placeTable(tables.get(id)!, frames.get(id)!)),
		rings: placeOptionalRings(routes, linkById),
	};
}
