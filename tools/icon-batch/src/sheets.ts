import { Effect, FileSystem, Path } from "effect";

import { initializeResvg, svgPng } from "./excalidraw-export";
import { prepareSvg } from "./imaging";
import { type MarkRecord, recordCost, RunStore } from "./store";

/** Marks per sheet: enough to scan hundreds quickly, few enough to read each. */
const SHEET_COLUMNS = 4;
const SHEET_ROWS = 8;

const CELL_WIDTH = 330;
const CELL_HEIGHT = 178;
const LABEL_HEIGHT = 40;
const SOURCE_SIZE = 112;
/** The previews carry the service's export padding: 8 around 112, 4 around 28. */
const LARGE_FRAME = 128;
const SMALL_FRAME = 36;
const GAP = 12;
/** Sheets rasterize at twice their units, so each preview shows at its own pixels. */
const SHEET_SCALE = 2;

export interface SheetPaper {
	readonly paper: string;
	readonly ink: string;
	readonly muted: string;
	readonly rule: string;
}

export const SHEET_PAPER = {
	light: { paper: "#ffffff", ink: "#1e1e1e", muted: "#6b6b6b", rule: "#dddddd" },
	// Excalidraw's dark canvas.
	dark: { paper: "#121212", ink: "#e3e3e3", muted: "#9a9a9a", rule: "#3a3a3a" },
} satisfies Record<string, SheetPaper>;

/** One mark on a contact sheet: its slug, a caption line, its source and its two previews. */
export interface SheetCell {
	readonly slug: string;
	readonly caption: string;
	readonly captionColor: string;
	readonly sourceSvg: string | undefined;
	readonly large: Uint8Array | undefined;
	readonly small: Uint8Array | undefined;
}

function escapeXml(text: string): string {
	return text.replace(/[<>&"']/gu, (character) => `&#${character.codePointAt(0)};`);
}

function image(x: number, y: number, size: number, png: string): string {
	return `<image x="${x}" y="${y}" width="${size}" height="${size}" href="data:image/png;base64,${png}"/>`;
}

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

function text(x: number, y: number, value: string, size: number, color: string): string {
	return `<text x="${x}" y="${y}" font-family="Excalifont" font-size="${size}" fill="${color}">${escapeXml(value)}</text>`;
}

function cellSvg(cell: SheetCell, paper: SheetPaper, x: number, y: number): string {
	const pieces = [
		`<rect x="${x + 2}" y="${y + 2}" width="${CELL_WIDTH - 4}" height="${CELL_HEIGHT - 4}" fill="none" stroke="${paper.rule}"/>`,
		text(x + 10, y + 18, cell.slug, 15, paper.ink),
		text(x + 10, y + 34, cell.caption, 11, cell.captionColor),
	];
	const top = y + LABEL_HEIGHT;
	if (cell.sourceSvg) {
		const source = prepareSvg({
			id: "sheet",
			source: { kind: "svg", svg: cell.sourceSvg, colors: [] },
			size: SOURCE_SIZE * SHEET_SCALE,
			quantize: false,
		});
		if (source) pieces.push(image(x + 10, top + 8, SOURCE_SIZE, source.png));
	}
	if (cell.large)
		pieces.push(image(x + 10 + SOURCE_SIZE + GAP, top, LARGE_FRAME, base64(cell.large)));
	if (cell.small) {
		pieces.push(
			image(
				x + 10 + SOURCE_SIZE + GAP + LARGE_FRAME + GAP,
				top + (LARGE_FRAME - SMALL_FRAME) / 2,
				SMALL_FRAME,
				base64(cell.small),
			),
		);
	}
	return pieces.join("");
}

/**
 * Lay cells out as PNG contact sheets of `SHEET_COLUMNS` × `SHEET_ROWS`.
 * `fileName` gets each sheet's two-digit page number and returns its path.
 */
export const writeContactSheets = Effect.fn("sketchi.iconBatch.writeContactSheets")(function* (
	cells: readonly SheetCell[],
	options: { readonly paper: SheetPaper; readonly fileName: (page: string) => string },
) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	yield* Effect.promise(initializeResvg);
	const perSheet = SHEET_COLUMNS * SHEET_ROWS;
	const written: string[] = [];
	for (let start = 0; start < cells.length; start += perSheet) {
		const page = cells.slice(start, start + perSheet);
		const width = SHEET_COLUMNS * CELL_WIDTH;
		const height = Math.ceil(page.length / SHEET_COLUMNS) * CELL_HEIGHT;
		const body = page
			.map((cell, index) =>
				cellSvg(
					cell,
					options.paper,
					(index % SHEET_COLUMNS) * CELL_WIDTH,
					Math.floor(index / SHEET_COLUMNS) * CELL_HEIGHT,
				),
			)
			.join("");
		const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width * SHEET_SCALE}" height="${height * SHEET_SCALE}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="${options.paper.paper}"/>${body}</svg>`;
		const sheet = options.fileName(String(start / perSheet + 1).padStart(2, "0"));
		yield* fs.makeDirectory(path.dirname(sheet), { recursive: true });
		yield* fs.writeFile(sheet, svgPng(svg));
		written.push(sheet);
	}
	return written;
});

/** One line on what happened to a mark. */
function verdictLine(record: MarkRecord): string {
	const chosen = record.chosen === undefined ? undefined : record.attempts[record.chosen];
	if (record.status === "failed" || !chosen) {
		const error = record.attempts.at(-1)?.error;
		return `failed: ${error?.tag ?? "no drawing"}`;
	}
	const author = (chosen.author ?? "unknown").replace("anthropic/claude-", "");
	const parts = chosen.recipe?.parts.length ?? 0;
	const verdict =
		record.status === "recognized"
			? "recognized"
			: `judge picked ${chosen.judge?.picked ?? "nothing"}`;
	return `${verdict} | ${author} r${chosen.rounds ?? 0} ${parts}p $${recordCost(record).toFixed(3)}`;
}

const reviewCell = Effect.fnUntraced(function* <E, R>(
	record: MarkRecord,
	loadSvg: (slug: string) => Effect.Effect<string | undefined, E, R>,
) {
	const fs = yield* FileSystem.FileSystem;
	const store = yield* RunStore;
	const preview = (size: 28 | 112) =>
		Effect.gen(function* () {
			if (record.chosen === undefined) return undefined;
			const file = store.previewPath(record.slug, record.chosen, size);
			return (yield* fs.exists(file)) ? yield* fs.readFile(file) : undefined;
		});
	return {
		slug: record.slug,
		caption: verdictLine(record),
		captionColor: record.status === "recognized" ? "#2f7d32" : "#c62828",
		sourceSvg: yield* loadSvg(record.slug),
		large: yield* preview(112),
		small: yield* preview(28),
	} satisfies SheetCell;
});

/**
 * Contact sheets for review: each mark's source, its drawing at four times
 * node size and at node size, with the judge's verdict. Recognized marks (the
 * ones promotion would add) and the rest go on separate sheets.
 */
export const writeSheets = Effect.fn("sketchi.iconBatch.writeSheets")(function* <E, R>(
	loadSvg: (slug: string) => Effect.Effect<string | undefined, E, R>,
	outDir: string,
) {
	const path = yield* Path.Path;
	const store = yield* RunStore;
	const records = (yield* store.records).filter((record) => record.status !== undefined);
	const groups: ReadonlyArray<readonly [string, MarkRecord[]]> = [
		["recognized", records.filter((record) => record.status === "recognized")],
		["review", records.filter((record) => record.status !== "recognized")],
	];
	const written: string[] = [];
	for (const [label, group] of groups) {
		const cells = yield* Effect.forEach(group, (record) => reviewCell(record, loadSvg));
		written.push(
			...(yield* writeContactSheets(cells, {
				paper: SHEET_PAPER.light,
				fileName: (page) => path.join(outDir, `${label}-${page}.png`),
			})),
		);
	}
	return written;
});
