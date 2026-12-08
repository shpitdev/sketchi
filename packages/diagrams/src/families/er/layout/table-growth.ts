import { type ErDiagram } from "../document";
import { type Candidate, candidateEnds, placeTables } from "./place-tables";
import { CORNER_CLEARANCE, PORT_STEP, lineSlots, portOrder, rowGroups } from "./ports";
import { linkOf, type PinnedEnd } from "./relationship-ends";
import { BODY_PADDING, ROW_HEIGHT, type Table, measureTable } from "./table-boxes";

type Boxes = Candidate["placement"]["boxes"];

/**
 * A row holding more ends on a side than this grows to a line for each end on
 * its fuller side, its field's text on the first, as a plain row draws it.
 */
const PLAIN_ROW_ENDS = 2;
/** Times a placement is made again, its tables grown to fit the ends the last one gave them. */
const GROWTH_PASSES = 2;

/**
 * Tables with room for the ends a placement gives their rows: a row holding
 * more than two ends on a side grows a line for each end on its fuller side,
 * and a last row makes room below its lowest port, clear of the table's
 * corner. A table keeps any room it already has. Undefined when every table
 * has enough.
 */
function grownTables(
	tables: ReadonlyMap<string, Table>,
	ends: readonly PinnedEnd[],
): Map<string, Table> | undefined {
	const counts = new Map<string, number>();
	for (const end of ends) {
		const { entity, row } = end.link[end.end];
		if (row === undefined || end.side === "top") continue;
		const key = `${entity}\u0000${end.side}\u0000${row.index}`;
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	let grown: Map<string, Table> | undefined;
	for (const table of tables.values()) {
		const { entity, growth } = table;
		const most = (index: number) =>
			Math.max(
				...(["left", "right"] as const).map(
					(side) => counts.get(`${entity.id}\u0000${side}\u0000${index}`) ?? 0,
				),
			);
		const rows = entity.fields.map((_, index) =>
			Math.max(
				growth.rows[index] ?? 0,
				most(index) > PLAIN_ROW_ENDS ? (most(index) - 1) * ROW_HEIGHT : 0,
			),
		);
		// The last row's lowest port: on its last line once grown, else half its
		// ends' spread below its middle.
		const last = entity.fields.length - 1;
		const extra = rows[last] ?? 0;
		const reach = extra > 0 ? extra / 2 : ((Math.max(1, most(last)) - 1) * PORT_STEP) / 2;
		const below = (ROW_HEIGHT + extra) / 2 + BODY_PADDING;
		const foot = Math.max(
			growth.foot,
			last < 0 ? 0 : 2 * Math.ceil(Math.max(0, reach + CORNER_CLEARANCE - below) / 2),
		);
		if (foot === growth.foot && rows.every((extra, index) => extra === (growth.rows[index] ?? 0)))
			continue;
		grown ??= new Map(tables);
		grown.set(entity.id, measureTable(entity, { rows, foot }));
	}
	return grown;
}

/**
 * The candidate placed again, in the columns it chose, with its tables grown
 * to fit the ends each placement gives their rows, until they fit.
 */
export function grownCandidate(diagram: ErDiagram, start: Candidate): Candidate {
	let candidate = start;
	for (let pass = 0; pass < GROWTH_PASSES; pass += 1) {
		const ends = candidateEnds(candidate);
		const tables = grownTables(candidate.tables, ends);
		if (!tables) break;
		const links = diagram.relationships.map((relationship) => linkOf(relationship, tables));
		const option = { ...start.option, arrangement: start.placement.arrangement };
		const ports = crowdedPorts(ends, candidate.placement.boxes, start.packed);
		candidate = { ...start, tables, links, placement: placeTables(tables, links, option, ports) };
	}
	return candidate;
}

/**
 * Where each end on a row that will grow meets it, from the row's middle, by
 * `<relationship>:<parent|child>`: on the line its port order gives it, or,
 * `packed`, a port step from the next.
 */
function crowdedPorts(
	ends: readonly PinnedEnd[],
	boxes: Boxes,
	packed: boolean,
): Map<string, number> {
	const groups = rowGroups(ends);
	const rowKey = (end: PinnedEnd) => `${end.link[end.end].entity}\u0000${end.row}`;
	const lines = new Map<string, number>();
	for (const row of groups)
		lines.set(
			rowKey(row[0]!),
			Math.max(lines.get(rowKey(row[0]!)) ?? 0, row.length, row[0]!.lines),
		);
	const ports = new Map<string, number>();
	for (const row of groups) {
		const count = lines.get(rowKey(row[0]!))!;
		if (count <= PLAIN_ROW_ENDS || row.length < 2) continue;
		const order = portOrder(row, ends, boxes);
		const port = (end: PinnedEnd, offset: number) =>
			ports.set(`${end.link.relationship.id}:${end.end}`, offset);
		// Packed, two ends stand around the middle as on a plain row, which the row aligns on.
		if (packed) {
			if (row.length > PLAIN_ROW_ENDS)
				[...order.ups, ...order.levels, ...order.downs].forEach((end, slot) =>
					port(end, (slot - (row.length - 1) / 2) * PORT_STEP),
				);
		} else
			for (const [end, slot] of lineSlots(order, count))
				port(end, (slot - (count - 1) / 2) * ROW_HEIGHT);
	}
	return ports;
}
