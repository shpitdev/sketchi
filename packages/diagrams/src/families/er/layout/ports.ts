import { type GraphAnchor } from "../../../graph/graph-options";
import { ER_FAN_STEP, type ErPlacement } from "./columns";
import { type Link, type PinnedEnd } from "./relationship-ends";
import { CELL_PADDING, ROW_HEIGHT, type Table } from "./table-boxes";

/**
 * Straight run at each end of a relationship: room for Excalidraw's crow's
 * foot or bar (20 units, drawn at full size on a last run of 40 or more) and,
 * past it, the ring of an optional end.
 */
export const END_RUN = 48;
/**
 * Ports on one side of a row sit at most this far apart, so two ends' bars
 * or feet (Excalidraw draws each 17 across) stand clear of each other, and
 * this far inside the row's band, so no port reads as the line between two
 * rows. Two ends share a row's side cleanly; a third bunches them.
 */
export const PORT_STEP = 22;
const PORT_MARGIN = 3;
/** How far across its line an end's bar or foot reaches, with a hair to spare (Excalidraw: 20 sin 25°). */
export const MARK_REACH = 9;
/** The router holds each port this far from its side's corners (scene's port padding). */
export const CORNER_CLEARANCE = 16;

type Boxes = ErPlacement["boxes"];

function rowOf(end: PinnedEnd, boxes: Boxes): number {
	return boxes.get(end.link[end.end].entity)!.y + end.row;
}

function portOf(end: PinnedEnd, boxes: Boxes): number {
	return boxes.get(end.link[end.end].entity)!.y + end.y;
}

/**
 * Whether two tables stand in one column: their middles meet, give or take
 * the half unit a column's rounding leaves between tables of odd widths.
 */
function sharesColumn(
	first: { readonly x: number; readonly width: number },
	second: { readonly x: number; readonly width: number },
): boolean {
	return Math.abs(first.x + first.width / 2 - (second.x + second.width / 2)) < 1;
}

function sameColumn(boxes: Boxes, a: PinnedEnd, b: PinnedEnd): boolean {
	return sharesColumn(boxes.get(a.link[a.end].entity)!, boxes.get(b.link[b.end].entity)!);
}

function insetOf(end: PinnedEnd, boxes: Boxes): number {
	const box = boxes.get(end.link[end.end].entity)!;
	const column = [...boxes.values()].filter((other) => sharesColumn(other, box));
	return end.side === "left"
		? box.x - Math.min(...column.map((other) => other.x))
		: Math.max(...column.map((other) => other.x + other.width)) - (box.x + box.width);
}

function partnerOf(ends: readonly PinnedEnd[], end: PinnedEnd): PinnedEnd {
	return ends.find((other) => other.link === end.link && other !== end)!;
}

export function rowGroups(ends: readonly PinnedEnd[]): PinnedEnd[][] {
	const rows = new Map<string, PinnedEnd[]>();
	for (const end of ends) {
		if (end.side === "top") continue;
		const key = `${end.link[end.end].entity}\u0000${end.side}\u0000${end.row}`;
		rows.set(key, [...(rows.get(key) ?? []), end]);
	}
	return [...rows.values()];
}

export function portOrder(
	row: readonly PinnedEnd[],
	ends: readonly PinnedEnd[],
	boxes: Boxes,
): { readonly ups: PinnedEnd[]; readonly levels: PinnedEnd[]; readonly downs: PinnedEnd[] } {
	const rise = (end: PinnedEnd) => rowOf(partnerOf(ends, end), boxes) - rowOf(end, boxes);
	const loop = (end: PinnedEnd) => (sameColumn(boxes, end, partnerOf(ends, end)) ? 1 : 0);
	return {
		ups: row.filter((end) => rise(end) < 0).sort((a, b) => loop(b) - loop(a) || rise(a) - rise(b)),
		levels: row.filter((end) => rise(end) === 0),
		downs: row
			.filter((end) => rise(end) > 0)
			.sort((a, b) => loop(a) - loop(b) || rise(a) - rise(b)),
	};
}

export function lineSlots(
	order: ReturnType<typeof portOrder>,
	lines: number,
): Map<PinnedEnd, number> {
	const { ups, levels, downs } = order;
	return new Map([
		...ups.map((end, slot) => [end, slot] as const),
		...levels.map((end, slot) => [end, ups.length + slot] as const),
		...downs.map((end, slot) => [end, lines - downs.length + slot] as const),
	]);
}

export function endAnchors(
	tables: ReadonlyMap<string, Table>,
	ends: readonly PinnedEnd[],
	boxes: Boxes,
	packed: boolean,
): Map<string, GraphAnchor> {
	const runs = spreadPorts(ends, boxes, packed);
	loopRuns(ends, boxes, runs);
	return new Map<string, GraphAnchor>(
		ends.map((end) => {
			const table = tables.get(end.link[end.end].entity)!;
			const offset =
				end.side === "top"
					? (parentSide(ends, end.link) === "left" ? -1 : 1) * (table.width / 2 - 2 * CELL_PADDING)
					: end.y - table.height / 2;
			const run = runs.get(end);
			return [
				`${end.link.relationship.id}:${end.end === "parent" ? "source" : "target"}`,
				{ side: end.side, offset, ...(run === undefined ? {} : { run }) },
			] as const;
		}),
	);
}

function spreadPorts(
	ends: readonly PinnedEnd[],
	boxes: Boxes,
	packed: boolean,
): Map<PinnedEnd, number> {
	const rows = rowGroups(ends);
	const [lowest, highest] = [
		(end: PinnedEnd) => end.top + PORT_MARGIN,
		(end: PinnedEnd) => end.bottom - PORT_MARGIN,
	];
	const runs = new Map<PinnedEnd, number>();
	for (const row of rows) {
		if (row.length < 2) continue;
		const order = portOrder(row, ends, boxes);
		const { ups, downs } = order;
		const { lines } = row[0]!;
		if (lines > 1 && !packed)
			for (const [end, slot] of lineSlots(order, lines))
				end.y = end.row + (slot - (lines - 1) / 2) * ROW_HEIGHT;
		else {
			const ordered = [...ups, ...order.levels, ...downs];
			const step = Math.min(PORT_STEP, (highest(row[0]!) - lowest(row[0]!)) / (ordered.length - 1));
			ordered.forEach((end, slot) => {
				end.y = end.row + (slot - (ordered.length - 1) / 2) * step;
			});
		}
		const run = (end: PinnedEnd, slot: number) =>
			runs.set(end, insetOf(end, boxes) + END_RUN + slot * ER_FAN_STEP);
		ups.forEach(run);
		downs.toReversed().forEach(run);
	}
	for (const row of rows) {
		if (row.length > 1) continue;
		const end = row[0]!;
		const partner = partnerOf(ends, end);
		if (partner.side === end.side || partner.side === "top") continue;
		const port = portOf(partner, boxes) - (rowOf(end, boxes) - end.row);
		if (port >= lowest(end) && port <= highest(end)) end.y = port;
	}
	for (const end of ends)
		if (end.side !== "top" && !runs.has(end) && insetOf(end, boxes) > 0)
			runs.set(end, insetOf(end, boxes) + END_RUN);
	const sides = new Map<string, PinnedEnd[]>();
	for (const end of ends) {
		if (end.side === "top") continue;
		const key = `${end.link[end.end].entity}\u0000${end.side}`;
		sides.set(key, [...(sides.get(key) ?? []), end]);
	}
	for (const side of sides.values()) {
		const { height } = boxes.get(side[0]!.link[side[0]!.end].entity)!;
		keepClear(
			side.sort((a, b) => a.row - b.row || a.y - b.y),
			(end) => Math.max(lowest(end), CORNER_CLEARANCE),
			(end) => Math.min(highest(end), height - CORNER_CLEARANCE),
		);
	}
	return runs;
}

function keepClear(
	side: readonly PinnedEnd[],
	lowest: (end: PinnedEnd) => number,
	highest: (end: PinnedEnd) => number,
): void {
	if (side.length < 2) return;
	const apart = (gap: number, index: number) =>
		side[index]!.row === side[index - 1]!.row ? gap : Math.max(gap, MARK_REACH);
	const fits = (gap: number) => {
		let port = -Infinity;
		for (const [index, end] of side.entries()) {
			port = Math.max(lowest(end), index > 0 ? port + apart(gap, index) : port);
			if (port > highest(end) + 1e-9) return false;
		}
		return true;
	};
	let [low, high] = [0, PORT_STEP];
	if (fits(high)) low = high;
	else
		for (let round = 0; round < 24; round += 1) {
			const middle = (low + high) / 2;
			if (fits(middle)) low = middle;
			else high = middle;
		}
	const latest = side.map(highest);
	for (let index = side.length - 2; index >= 0; index -= 1)
		latest[index] = Math.min(latest[index]!, latest[index + 1]! - apart(low, index + 1));
	let previous = -Infinity;
	for (const [index, end] of side.entries()) {
		const earliest = index > 0 ? previous + apart(low, index) : -Infinity;
		end.y = Math.min(Math.max(end.y, lowest(end), earliest), latest[index]!);
		previous = end.y;
	}
}

function loopRuns(ends: readonly PinnedEnd[], boxes: Boxes, runs: Map<PinnedEnd, number>): void {
	const loops = ends
		.filter((end) => end.end === "parent")
		.flatMap((parent) => {
			const child = partnerOf(ends, parent);
			const sameSide = parent.side === child.side && parent.side !== "top";
			return sameSide && sameColumn(boxes, parent, child) ? [{ parent, child }] : [];
		})
		.sort(
			(a, b) =>
				Math.abs(portOf(a.parent, boxes) - portOf(a.child, boxes)) -
				Math.abs(portOf(b.parent, boxes) - portOf(b.child, boxes)),
		);
	const placed: {
		readonly end: PinnedEnd;
		readonly top: number;
		readonly bottom: number;
		readonly tip: number;
	}[] = [];
	for (const { parent, child } of loops) {
		const [from, to] = [
			boxes.get(parent.link.parent.entity)!,
			boxes.get(parent.link.child.entity)!,
		];
		const slot = (end: PinnedEnd) =>
			(runs.get(end) ?? insetOf(end, boxes) + END_RUN) - insetOf(end, boxes);
		const run = Math.max(slot(parent), slot(child));
		const [top, bottom] = [portOf(parent, boxes), portOf(child, boxes)].sort((a, b) => a - b) as [
			number,
			number,
		];
		const inner = placed.filter(
			(loop) =>
				loop.end.side === parent.side &&
				sameColumn(boxes, loop.end, parent) &&
				loop.top <= bottom &&
				top <= loop.bottom,
		);
		if (parent.side === "left") {
			const tip = Math.min(
				from.x - insetOf(parent, boxes) - run,
				...inner.map((loop) => loop.tip - ER_FAN_STEP),
			);
			runs.set(parent, from.x - tip);
			runs.set(child, to.x - tip);
			placed.push({ end: parent, top, bottom, tip });
		} else {
			const tip = Math.max(
				from.x + from.width + insetOf(parent, boxes) + run,
				...inner.map((loop) => loop.tip + ER_FAN_STEP),
			);
			runs.set(parent, tip - from.x - from.width);
			runs.set(child, tip - to.x - to.width);
			placed.push({ end: parent, top, bottom, tip });
		}
	}
}

function parentSide(ends: readonly PinnedEnd[], link: Link): GraphAnchor["side"] {
	return ends.find((end) => end.link === link && end.end === "parent")?.side ?? "right";
}
