import { type GraphAnchor } from "../../../graph/graph-options";
import { type ErCardinality, type ErRelationship, erNameKey, parseErEnd } from "../document";
import { type ErPlacement } from "./columns";
import { HEADER_HEIGHT, ROW_HEIGHT, type Row, type Table } from "./table-boxes";

function single(cardinality: ErCardinality): boolean {
	return cardinality === "one" || cardinality === "zero-or-one";
}

/**
 * One end of a relationship as drawn: its table, the row it attaches to (none
 * for the name band), that row's or band's middle, top and bottom, all from
 * the table's top, the lines a grown row holds, and its head.
 */
interface End {
	readonly entity: string;
	readonly row: Row | undefined;
	readonly y: number;
	readonly top: number;
	readonly bottom: number;
	readonly lines: number;
	readonly cardinality: ErCardinality;
}

/** A relationship oriented from its referenced (parent) end to the end holding the key (child). */
export interface Link {
	readonly relationship: ErRelationship;
	readonly parent: End;
	readonly child: End;
}

/**
 * Orient a relationship parent first: the one end of a one-to-many, the end
 * whose field is a plain primary key in a one-to-one, otherwise as written.
 */
export function linkOf(relationship: ErRelationship, tables: ReadonlyMap<string, Table>): Link {
	const [from, to] = [parseErEnd(relationship.from), parseErEnd(relationship.to)];
	const field = (end: typeof from) =>
		end.field === undefined
			? undefined
			: tables
					.get(end.entity)!
					.entity.fields.find((candidate) => erNameKey(candidate.name) === erNameKey(end.field!));
	// An end without a field, opposite one with a field, attaches at its table's single primary key.
	const rowOf = (end: typeof from, other: typeof from) => {
		const table = tables.get(end.entity)!;
		if (end.field !== undefined) return table.rows.get(erNameKey(end.field))!;
		const keys = table.entity.fields.filter((candidate) => candidate.pk);
		if (other.field !== undefined && keys.length === 1)
			return table.rows.get(erNameKey(keys[0]!.name))!;
		return undefined;
	};
	const endOf = (end: typeof from, other: typeof from, cardinality: ErCardinality): End => {
		const row = rowOf(end, other);
		return {
			entity: end.entity,
			row,
			y: row?.middle ?? HEADER_HEIGHT / 2,
			top: row?.top ?? 0,
			bottom: row ? row.top + row.height : HEADER_HEIGHT,
			lines: row ? row.height / ROW_HEIGHT : 1,
			cardinality,
		};
	};
	const ends = {
		from: endOf(from, to, relationship.fromCardinality),
		to: endOf(to, from, relationship.toCardinality),
	};
	const plainKey = (end: typeof from) => {
		const found = field(end);
		return found !== undefined && found.pk === true && found.fk !== true;
	};
	const fromIsParent =
		single(relationship.fromCardinality) !== single(relationship.toCardinality)
			? single(relationship.fromCardinality)
			: !(plainKey(to) && !plainKey(from));
	return fromIsParent
		? { relationship, parent: ends.from, child: ends.to }
		: { relationship, parent: ends.to, child: ends.from };
}

export interface PinnedEnd {
	readonly link: Link;
	readonly end: "parent" | "child";
	side: GraphAnchor["side"];
	/** The line of the row or name band the end attaches to, from its table's top. */
	readonly row: number;
	/** That row's or band's top and bottom, and the lines a grown row holds. */
	readonly top: number;
	readonly bottom: number;
	readonly lines: number;
	/** Its port on that row. */
	y: number;
}

/**
 * Each end of a placement's links, on the side the placement gives it, at its
 * row's middle.
 */
export function pinnedEnds(links: readonly Link[], placement: ErPlacement): PinnedEnd[] {
	const ends: PinnedEnd[] = links.flatMap((link) => {
		const sides = placement.sides.get(link.relationship.id)!;
		return (["parent", "child"] as const).map((end) => {
			const { y, top, bottom, lines } = link[end];
			return { link, end, side: sides[end], row: y, top, bottom, lines, y };
		});
	});
	// A loop whose two ends would meet leaves its table's side and returns over its top.
	for (const link of links) {
		if (link.parent.entity !== link.child.entity) continue;
		const [parent, child] = ends.filter((end) => end.link === link);
		if (parent && child && parent.row === child.row) child.side = "top";
	}
	return ends;
}
