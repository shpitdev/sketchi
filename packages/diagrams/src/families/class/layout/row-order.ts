import { isotonic } from "../../rank-sequences";

import { type Graph } from "./class-graph";
import { MAX_ROUNDS } from "./rows";
import { BOX_GAP, CLASS_TRACK_STEP, CORRIDOR_WIDTH } from "./placement-spacing";

const CORRIDOR_GAP = 30;
const ORDER_SWEEPS = 8;
const ALIGN_SWEEPS = 12;
/** Each box between two side-by-side ends costs as much as a crossing. */
const FLAT_BETWEEN = 1;
/** How strongly a corridor holds to a straight line. */
const CORRIDOR_WEIGHT = 4;
/** How much harder a generalization pulls its two classes into line than another relationship. */
const GENERALIZATION_WEIGHT = 3;

/**
 * What stands in the rows: the boxes and, for each relationship that skips a
 * row, a corridor in every row it passes, so its line runs straight down
 * between the boxes there.
 */
export interface Layers {
	readonly row: readonly number[];
	readonly width: readonly number[];
	readonly corridor: readonly boolean[];
	/** Items joined across neighboring rows by a relationship or a stretch of one. */
	readonly segments: readonly {
		readonly upper: number;
		readonly lower: number;
		/** A generalization pulls its classes into line harder than other relationships. */
		readonly weight: number;
	}[];
	/** Relationships between two boxes of one row. */
	readonly flats: readonly { readonly a: number; readonly b: number }[];
	/** Each relationship's items from its `from` box to its `to` box, by link index. */
	readonly chains: readonly (readonly number[])[];
}

export function layersOf(graph: Graph, row: readonly number[]): Layers {
	const rows = [...row];
	const width = graph.boxes.map((box) => box.width);
	const corridor = graph.boxes.map(() => false);
	const segments: { upper: number; lower: number; weight: number }[] = [];
	const flats: { a: number; b: number }[] = [];
	const chains: number[][] = [];
	for (const link of graph.links) {
		const [from, to] = [graph.index.get(link.from)!, graph.index.get(link.to)!];
		if (from === to) {
			chains.push([from]);
			continue;
		}
		const [a, b] = [row[from]!, row[to]!];
		if (a === b) {
			flats.push({ a: from, b: to });
			chains.push([from, to]);
			continue;
		}
		const step = Math.sign(b - a);
		const chain = [from];
		for (let at = a + step; at !== b; at += step) {
			const item = rows.length;
			rows.push(at);
			width.push(CORRIDOR_WIDTH);
			corridor.push(true);
			chain.push(item);
		}
		chain.push(to);
		const weight = link.generalization ? GENERALIZATION_WEIGHT : 1;
		for (const [index, item] of chain.slice(1).entries()) {
			const previous = chain[index]!;
			segments.push(
				rows[previous]! < rows[item]!
					? { upper: previous, lower: item, weight }
					: { upper: item, lower: previous, weight },
			);
		}
		chains.push(chain);
	}
	return { row: rows, width, corridor, segments, flats, chains };
}

/** Least room between two neighbors of one row: wide enough for the labels of a line between them. */
export function gapBetween(
	layers: Layers,
	room: ReadonlyMap<string, number>,
	a: number,
	b: number,
): number {
	const corridors = [a, b].filter((item) => layers.corridor[item]).length;
	if (corridors === 2) return CLASS_TRACK_STEP;
	if (corridors === 1)
		return Math.max(CORRIDOR_GAP, room.get(a < b ? `${a}:${b}` : `${b}:${a}`) ?? 0);
	return Math.max(BOX_GAP, room.get(a < b ? `${a}:${b}` : `${b}:${a}`) ?? 0);
}

/**
 * Left edges of each item when its row is packed in order, gap apart, from 0.
 * Two boxes a line joins keep its room between them even with corridors between.
 */
function packOffsets(
	layers: Layers,
	room: ReadonlyMap<string, number>,
	items: readonly number[],
): number[] {
	const offsets: number[] = [];
	for (const [index, item] of items.entries()) {
		if (index === 0) {
			offsets.push(0);
			continue;
		}
		const previous = items[index - 1]!;
		let offset =
			offsets[index - 1]! + layers.width[previous]! + gapBetween(layers, room, previous, item);
		for (const [at, earlier] of items.slice(0, index - 1).entries()) {
			const need = room.get(earlier < item ? `${earlier}:${item}` : `${item}:${earlier}`);
			if (need !== undefined)
				offset = Math.max(offset, offsets[at]! + layers.width[earlier]! + need);
		}
		offsets.push(offset);
	}
	return offsets;
}

/** Each item's center when its row is packed in order and centered on 0. */
function packed(
	layers: Layers,
	room: ReadonlyMap<string, number>,
	rows: readonly (readonly number[])[],
): number[] {
	const center = layers.row.map(() => 0);
	for (const items of rows) {
		const offsets = packOffsets(layers, room, items);
		const total = items.length > 0 ? offsets.at(-1)! + layers.width[items.at(-1)!]! : 0;
		for (const [index, item] of items.entries())
			center[item] = offsets[index]! + layers.width[item]! / 2 - total / 2;
	}
	return center;
}

/**
 * Crossings between segments across each channel, each drawn straight from
 * center to center, plus each box standing between two side-by-side ends and
 * each pair of side-by-side links that interleave.
 */
function orderCrossings(
	layers: Layers,
	rows: readonly (readonly number[])[],
	center: readonly number[],
): number {
	const channels = new Map<number, { upper: number; lower: number }[]>();
	for (const { upper, lower } of layers.segments) {
		const list = channels.get(layers.row[upper]!) ?? [];
		list.push({ upper: center[upper]!, lower: center[lower]! });
		channels.set(layers.row[upper]!, list);
	}
	let crossings = 0;
	for (const list of channels.values())
		for (const [index, segment] of list.entries())
			for (const other of list.slice(index + 1))
				if ((segment.upper - other.upper) * (segment.lower - other.lower) < 0) crossings += 1;
	const position = new Map<number, number>();
	for (const items of rows) for (const [index, item] of items.entries()) position.set(item, index);
	const spans = layers.flats.map(({ a, b }) => {
		const [low, high] = [position.get(a)!, position.get(b)!].sort((p, q) => p - q) as [
			number,
			number,
		];
		return { row: layers.row[a]!, low, high };
	});
	for (const span of spans) {
		const items = rows[span.row]!;
		for (let at = span.low + 1; at < span.high; at += 1)
			if (!layers.corridor[items[at]!]) crossings += FLAT_BETWEEN;
	}
	for (const [index, span] of spans.entries())
		for (const other of spans.slice(index + 1))
			if (
				span.row === other.row &&
				((span.low < other.low && other.low < span.high && span.high < other.high) ||
					(other.low < span.low && span.low < other.high && other.high < span.high))
			)
				crossings += 1;
	return crossings;
}

/** Order each row by where its items' neighbors sit, keeping the order with the fewest crossings. */
export function orderRows(layers: Layers, room: ReadonlyMap<string, number>): number[][] {
	const count = Math.max(...layers.row) + 1;
	let rows = Array.from({ length: count }, () => [] as number[]);
	for (const [item, at] of layers.row.entries()) rows[at]!.push(item);
	const around = layers.row.map(() => [] as { other: number; weight: number }[]);
	for (const { upper, lower } of layers.segments) {
		around[upper]!.push({ other: lower, weight: 1 });
		around[lower]!.push({ other: upper, weight: 1 });
	}
	for (const { a, b } of layers.flats) {
		around[a]!.push({ other: b, weight: 0.5 });
		around[b]!.push({ other: a, weight: 0.5 });
	}
	let center = packed(layers, room, rows);
	let best = {
		rows: rows.map((items) => [...items]),
		crossings: orderCrossings(layers, rows, center),
	};
	for (let sweep = 0; sweep < ORDER_SWEEPS && best.crossings > 0; sweep += 1) {
		const sequence = [...rows.keys()];
		if (sweep % 2 === 1) sequence.reverse();
		for (const at of sequence) {
			const key = new Map<number, number>();
			for (const item of rows[at]!) {
				let sum = 0;
				let weight = 0;
				for (const { other, weight: w } of around[item]!) {
					sum += w * center[other]!;
					weight += w;
				}
				key.set(item, weight > 0 ? sum / weight : center[item]!);
			}
			rows[at] = [...rows[at]!].sort(
				(a, b) => key.get(a)! - key.get(b)! || center[a]! - center[b]!,
			);
			center = packed(layers, room, rows);
		}
		const crossings = orderCrossings(layers, rows, center);
		if (crossings < best.crossings) best = { rows: rows.map((items) => [...items]), crossings };
	}
	rows = best.rows;
	// Corridors from a parent through the row of its other children spread evenly
	// among them, one to a gap, so each line below drops straight through its own gap.
	rows = rows.map((items) => {
		const parentOf = (item: number) =>
			layers.segments.find((segment) => segment.lower === item)?.upper;
		const groups = new Map<number, number[]>();
		for (const item of items) {
			const parent = parentOf(item);
			if (parent !== undefined) groups.set(parent, [...(groups.get(parent) ?? []), item]);
		}
		let reordered = items;
		for (const members of groups.values()) {
			const corridors = members.filter((item) => layers.corridor[item]);
			const children = members.filter((item) => !layers.corridor[item]);
			if (corridors.length === 0 || children.length < 2) continue;
			const spread: number[] = [];
			for (const [index, child] of children.entries()) {
				spread.push(child);
				const from = Math.round((index * corridors.length) / (children.length - 1));
				const to = Math.round(((index + 1) * corridors.length) / (children.length - 1));
				if (index < children.length - 1) spread.push(...corridors.slice(from, to));
			}
			const slots = reordered.flatMap((item, at) => (members.includes(item) ? [at] : []));
			const next = [...reordered];
			for (const [index, at] of slots.entries()) next[at] = spread[index]!;
			reordered = next;
		}
		return reordered;
	});
	const spreadRows = rows;
	rows = best.rows;
	if (
		orderCrossings(layers, spreadRows, packed(layers, room, spreadRows)) <=
		orderCrossings(layers, rows, packed(layers, room, rows))
	)
		rows = spreadRows;
	// Then swap neighbors while that removes crossings.
	let crossings = orderCrossings(layers, rows, packed(layers, room, rows));
	for (let improved = crossings > 0, round = 0; improved && round < MAX_ROUNDS; round += 1) {
		improved = false;
		for (const items of rows)
			for (let index = 0; index + 1 < items.length; index += 1) {
				[items[index], items[index + 1]] = [items[index + 1]!, items[index]!];
				const swapped = orderCrossings(layers, rows, packed(layers, room, rows));
				if (swapped < crossings) {
					crossings = swapped;
					improved = true;
				} else [items[index], items[index + 1]] = [items[index + 1]!, items[index]!];
			}
	}
	return rows;
}

/**
 * Slide items along their rows, keeping order and gaps, so each superclass
 * centers over its subclasses, each line between rows comes as near
 * vertical as the others allow, and each corridor runs straight.
 */
export function alignColumns(
	layers: Layers,
	room: ReadonlyMap<string, number>,
	rows: readonly (readonly number[])[],
): number[] {
	const center = packed(layers, room, rows);
	const around = layers.row.map(() => [] as { other: number; weight: number }[]);
	for (const { upper, lower, weight } of layers.segments) {
		around[upper]!.push({ other: lower, weight });
		around[lower]!.push({ other: upper, weight });
	}
	for (let sweep = 0; sweep < ALIGN_SWEEPS; sweep += 1) {
		const sequence = [...rows.keys()];
		if (sweep % 2 === 1) sequence.reverse();
		for (const at of sequence) {
			const items = rows[at]!;
			if (items.length === 0) continue;
			const desired: number[] = [];
			const weights: number[] = [];
			for (const item of items) {
				const others = around[item]!;
				if (others.length === 0) {
					desired.push(center[item]!);
					weights.push(0.05);
					continue;
				}
				const total = others.reduce((sum, { weight }) => sum + weight, 0);
				desired.push(
					others.reduce((sum, { other, weight }) => sum + weight * center[other]!, 0) / total,
				);
				weights.push(layers.corridor[item] ? CORRIDOR_WEIGHT : total);
			}
			const offsets = packOffsets(layers, room, items);
			const fitted = isotonic(
				desired.map((value, index) => value - layers.width[items[index]!]! / 2 - offsets[index]!),
				weights,
			);
			for (const [index, item] of items.entries())
				center[item] = fitted[index]! + offsets[index]! + layers.width[item]! / 2;
		}
	}
	// Boxes at either end of a row with no line to another row close up on the
	// nearest box that has one, so a row never trails off past a gap it doesn't need.
	for (const items of rows) {
		const offsets = packOffsets(layers, room, items);
		const slack = (index: number) =>
			center[items[index]!]! - layers.width[items[index]!]! / 2 - offsets[index]!;
		const first = items.findIndex((item) => around[item]!.length > 0);
		const last = items.findLastIndex((item) => around[item]!.length > 0);
		if (first < 0) continue;
		for (const [index, item] of items.entries())
			if (index < first || index > last)
				center[item] =
					slack(index < first ? first : last) + offsets[index]! + layers.width[item]! / 2;
	}
	// Whole-unit left edges, so ports and their partners meet exactly.
	return center.map((value, item) => {
		const half = layers.width[item]! / 2;
		return Math.round(value - half) + half;
	});
}
