import { estimateTextWidth } from "@sketchi/drawing";
import { type ErEntity, erEntityName, erFieldKeys, erNameKey } from "../document";

/** The band at a table's top that carries its name. */
export const HEADER_HEIGHT = 40;
const NAME_FONT_SIZE = 16;
/** Field rows: one line of 14 px text each, a line height of 2 apart. */
const FIELD_FONT_SIZE = 14;
export const ROW_HEIGHT = 28;
export const BODY_PADDING = 6;
export const CELL_PADDING = 14;
const KEY_GAP = 8;
const TYPE_GAP = 16;
const MIN_TABLE_WIDTH = 160;
/**
 * How far a grown key row's tint stands inside the table's outline and the
 * name band's rule so it never covers their strokes.
 */
const KEY_BAND_INSET = 2;

/** A field's row: its place among the fields, and its top, height and middle from the table's top. */
export interface Row {
	readonly index: number;
	readonly top: number;
	readonly height: number;
	readonly middle: number;
}

/**
 * Room a table makes for the ends on its rows: extra height for each row,
 * by its place among the fields, and room below the last row.
 */
export interface Growth {
	readonly rows: readonly number[];
	readonly foot: number;
}

/** A table's size and the text of its three columns: keys, field names and types. */
export interface Table {
	readonly entity: ErEntity;
	readonly name: string;
	readonly width: number;
	readonly height: number;
	readonly keys: readonly string[];
	readonly names: readonly string[];
	readonly types: readonly string[];
	readonly keyWidth: number;
	readonly nameWidth: number;
	readonly typeWidth: number;
	/** Each field's row, by its name's key. */
	readonly rows: ReadonlyMap<string, Row>;
	readonly growth: Growth;
}

const columnWidth = (lines: readonly string[]) =>
	Math.ceil(Math.max(0, ...lines.map((line) => estimateTextWidth(line, FIELD_FONT_SIZE))));

const NO_GROWTH: Growth = { rows: [], foot: 0 };

export function measureTable(entity: ErEntity, growth: Growth = NO_GROWTH): Table {
	const name = erEntityName(entity);
	const keys = entity.fields.map((field) => erFieldKeys(field).join(" "));
	// A nullable field reads `type?`, or `name?` when it has no type.
	const names = entity.fields.map(
		(field) => `${field.name.trim()}${field.nullable && !field.type ? "?" : ""}`,
	);
	const types = entity.fields.map((field) =>
		field.type ? `${field.type}${field.nullable ? "?" : ""}` : "",
	);
	const [keyWidth, nameWidth, typeWidth] = [keys, names, types].map(columnWidth) as [
		number,
		number,
		number,
	];
	const body =
		CELL_PADDING +
		keyWidth +
		(keyWidth > 0 ? KEY_GAP : 0) +
		nameWidth +
		(typeWidth > 0 ? TYPE_GAP + typeWidth : 0) +
		CELL_PADDING;
	const header = Math.ceil(estimateTextWidth(name, NAME_FONT_SIZE)) + 2 * CELL_PADDING;
	let top = HEADER_HEIGHT + BODY_PADDING;
	const rows = entity.fields.map((field, index): readonly [string, Row] => {
		const height = ROW_HEIGHT + (growth.rows[index] ?? 0);
		top += height;
		return [erNameKey(field.name), { index, top: top - height, height, middle: top - height / 2 }];
	});
	return {
		entity,
		name,
		width: Math.max(MIN_TABLE_WIDTH, body, header),
		height: entity.fields.length > 0 ? top + BODY_PADDING + growth.foot : HEADER_HEIGHT,
		keys,
		names,
		types,
		keyWidth,
		nameWidth,
		typeWidth,
		rows: new Map(rows),
		growth,
	};
}

interface Rect {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

export type TableColumn = "keys" | "fields" | "types";

interface TableCell {
	readonly column: TableColumn;
	readonly row: number | undefined;
	readonly text: string;
	readonly x: number;
	readonly y: number;
	readonly maxWidth: number;
	readonly fontSize: number;
	readonly lineHeight: number;
}

interface KeyRowBand extends Rect {
	readonly index: number;
	readonly label: string;
}

export interface PlacedTable {
	readonly table: Table;
	readonly outline: Rect;
	readonly nameBand: Rect;
	readonly nameText: {
		readonly x: number;
		readonly y: number;
		readonly maxWidth: number;
		readonly fontSize: number;
	};
	readonly cells: readonly TableCell[];
	readonly keyRows: readonly KeyRowBand[];
}

export function placeTable(
	table: Table,
	at: { readonly x: number; readonly y: number },
): PlacedTable {
	return {
		table,
		outline: { x: at.x, y: at.y, width: table.width, height: table.height },
		nameBand: { x: at.x, y: at.y, width: table.width, height: HEADER_HEIGHT },
		nameText: {
			x: at.x + table.width / 2,
			y: at.y + HEADER_HEIGHT / 2,
			maxWidth: table.width - 2 * CELL_PADDING,
			fontSize: NAME_FONT_SIZE,
		},
		cells: tableCells(table, at),
		keyRows: keyRowBands(table, at),
	};
}

function tableCells(table: Table, at: { readonly x: number; readonly y: number }): TableCell[] {
	if (table.entity.fields.length === 0) return [];
	const top = at.y + HEADER_HEIGHT + BODY_PADDING;
	const height = table.entity.fields.length * ROW_HEIGHT;
	const rows = [...table.rows.values()];
	// Converted text is centered on its point; each column starts at its left edge.
	// Rows of one height share a text per column; where a row grew, each row with
	// text has its own, at the row's middle.
	const column = (
		name: TableColumn,
		lines: readonly string[],
		left: number,
		width: number,
	): TableCell[] =>
		table.growth.rows.some((extra) => extra > 0)
			? rows.flatMap((row) =>
					lines[row.index]
						? [
								{
									column: name,
									row: row.index,
									text: lines[row.index]!,
									x: left + width / 2,
									y: at.y + row.middle,
									maxWidth: width,
									fontSize: FIELD_FONT_SIZE,
									lineHeight: ROW_HEIGHT / FIELD_FONT_SIZE,
								},
							]
						: [],
				)
			: [
					{
						column: name,
						row: undefined,
						text: lines.join("\n"),
						x: left + width / 2,
						y: top + height / 2,
						maxWidth: width,
						fontSize: FIELD_FONT_SIZE,
						lineHeight: ROW_HEIGHT / FIELD_FONT_SIZE,
					},
				];
	const keysLeft = at.x + CELL_PADDING;
	const fieldsLeft = table.keyWidth > 0 ? keysLeft + (table.keyWidth + KEY_GAP) : keysLeft;
	return [
		...(table.keyWidth > 0 ? column("keys", table.keys, keysLeft, table.keyWidth) : []),
		...column("fields", table.names, fieldsLeft, table.nameWidth),
		...(table.typeWidth > 0
			? column("types", table.types, fieldsLeft + table.nameWidth + TYPE_GAP, table.typeWidth)
			: []),
	];
}

/**
 * A grown row reads as one key row, tinted across the table behind its text
 * and every end it holds. The tint meets its neighbors: the name band's rule
 * above a first row, the outline below a last, the rows beside any other.
 */
function keyRowBands(table: Table, at: { readonly x: number; readonly y: number }): KeyRowBand[] {
	return [...table.rows.values()].flatMap((row): KeyRowBand[] => {
		if ((table.growth.rows[row.index] ?? 0) === 0) return [];
		const top = row.index === 0 ? HEADER_HEIGHT + KEY_BAND_INSET : row.top;
		const bottom =
			row.index === table.entity.fields.length - 1
				? table.height - KEY_BAND_INSET
				: row.top + row.height;
		return [
			{
				index: row.index,
				label: table.names[row.index]!,
				x: at.x + KEY_BAND_INSET,
				y: at.y + top,
				width: table.width - 2 * KEY_BAND_INSET,
				height: bottom - top,
			},
		];
	});
}
