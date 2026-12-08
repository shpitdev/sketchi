import { type Item, type SankeyGraph, type Segment } from "./sankey-graph";
import { NODE_GAP } from "./sankey-metrics";

const ORDER_SWEEPS = 12;
/** Passes moving each item to its best place in its column, while one helps. */
const SIFT_PASSES = 8;
/** Pair comparisons the ordering may spend before it settles on its best order. */
const ORDER_WORK_BUDGET = 4_000_000;

interface CrossingScore {
	readonly count: number;
	/** The sum over crossing pairs of the product of their values: what a reader sees. */
	readonly weighted: number;
}

/**
 * Pairs of segments in one gap that cross: their ends sit in opposite orders.
 * Each pair weighs the product of its values, so two wide bands crossing cost
 * far more than two slivers.
 */
function gapCrossings(segments: readonly Segment[], position: ReadonlyMap<Item, number>) {
	let count = 0;
	let weighted = 0;
	for (let i = 0; i < segments.length; i += 1) {
		const a = segments[i]!;
		const af = position.get(a.from)!;
		const at = position.get(a.to)!;
		for (let j = i + 1; j < segments.length; j += 1) {
			const b = segments[j]!;
			if (a.from === b.from || a.to === b.to) continue;
			if ((af - position.get(b.from)!) * (at - position.get(b.to)!) < 0) {
				count += 1;
				weighted += a.value * b.value;
			}
		}
	}
	return { count, weighted, work: (segments.length * (segments.length - 1)) / 2 };
}

// Ordering: each column is ordered so as little band weight crosses as possible: barycenter
// sweeps, then moving each item to its best place in its column, keeping the authored order
// whenever nothing beats it. Crossing count breaks ties.

export function positions(items: readonly (readonly Item[])[]) {
	const position = new Map<Item, number>();
	for (const column of items) column.forEach((item, index) => position.set(item, index));
	return position;
}

function scoreGaps(graph: SankeyGraph, gaps: readonly number[]): CrossingScore {
	const position = positions(graph.items);
	let count = 0;
	let weighted = 0;
	for (const gap of gaps) {
		const result = gapCrossings(graph.gapSegments[gap]!, position);
		count += result.count;
		weighted += result.weighted;
		graph.work += result.work;
	}
	return { count, weighted };
}

export function score(graph: SankeyGraph): CrossingScore {
	return scoreGaps(
		graph,
		graph.gapSegments.map((_, gap) => gap),
	);
}

/**
 * Scores compare relative to their own size: weights scale with the square of the
 * values, so an absolute tolerance would let the unit decide the order.
 */
function better(a: CrossingScore, b: CrossingScore) {
	const tolerance = 1e-9 * Math.max(Math.abs(a.weighted), Math.abs(b.weighted));
	return (
		a.weighted < b.weighted - tolerance ||
		(Math.abs(a.weighted - b.weighted) <= tolerance && a.count < b.count)
	);
}

function centers(column: readonly Item[]) {
	const center = new Map<Item, number>();
	let y = 0;
	for (const item of column) {
		center.set(item, y + item.height / 2);
		y += item.height + NODE_GAP;
	}
	return center;
}

function reorder(graph: SankeyGraph, column: number, side: "in" | "out") {
	const { items } = graph;
	const other = centers(items[side === "in" ? column - 1 : column + 1]!);
	const own = centers(items[column]!);
	const key = new Map(
		items[column]!.map((item) => {
			const list = (side === "in" ? graph.segmentsInto : graph.segmentsOutOf).get(item) ?? [];
			const weight = list.reduce((sum, segment) => sum + segment.value, 0);
			if (weight === 0) return [item, own.get(item)!] as const;
			const sum = list.reduce(
				(total, segment) =>
					total + segment.value * other.get(side === "in" ? segment.from : segment.to)!,
				0,
			);
			return [item, sum / weight] as const;
		}),
	);
	items[column]!.sort((a, b) => key.get(a)! - key.get(b)!);
}

function snapshot(items: readonly (readonly Item[])[]) {
	return items.map((column) => [...column]);
}

function restore(items: Item[][], order: readonly (readonly Item[])[]) {
	items.splice(0, items.length, ...order.map((column) => [...column]));
}

/** Barycenter sweeps from the current order; the best order they pass through. */
function sweeps(graph: SankeyGraph) {
	let found = snapshot(graph.items);
	let foundScore = score(graph);
	for (let sweep = 0; sweep < ORDER_SWEEPS && graph.work < ORDER_WORK_BUDGET; sweep += 1) {
		for (let column = 1; column < graph.columns; column += 1) reorder(graph, column, "in");
		for (let column = graph.columns - 2; column >= 0; column -= 1) reorder(graph, column, "out");
		const current = score(graph);
		if (better(current, foundScore)) {
			foundScore = current;
			found = snapshot(graph.items);
		}
	}
	return found;
}

/**
 * Move each item to the place in its column where the least weight crosses, while
 * a move helps; an adjacent swap is the smallest such move.
 */
function sift(graph: SankeyGraph) {
	for (let pass = 0, improved = true; improved && pass < SIFT_PASSES; pass += 1) {
		improved = false;
		for (const [column, list] of graph.items.entries()) {
			const gaps = [column - 1, column].filter((gap) => gap >= 0 && gap < graph.gapSegments.length);
			for (const item of [...list]) {
				if (graph.work >= ORDER_WORK_BUDGET) break;
				const from = list.indexOf(item);
				let place = from;
				let placeScore = scoreGaps(graph, gaps);
				list.splice(from, 1);
				for (let index = 0; index <= list.length; index += 1) {
					if (index === from) continue;
					list.splice(index, 0, item);
					const moved = scoreGaps(graph, gaps);
					list.splice(index, 1);
					if (better(moved, placeScore)) {
						place = index;
						placeScore = moved;
					}
				}
				list.splice(place, 0, item);
				if (place !== from) improved = true;
			}
		}
	}
	return score(graph);
}

/**
 * Local search finds local optima, so it starts from several orders: the authored
 * one, the barycenter sweeps' best, and the sweeps' best from the reversed authored
 * order. The lightest result wins.
 */
export function orderColumns(graph: SankeyGraph) {
	const { items } = graph;
	let best = snapshot(items);
	let bestScore = score(graph);
	const authored = snapshot(items);
	const starts = [authored, sweeps(graph)];
	restore(
		items,
		authored.map((column) => column.toReversed()),
	);
	starts.push(sweeps(graph));
	for (const start of starts) {
		if (graph.work >= ORDER_WORK_BUDGET) break;
		restore(items, start);
		const sifted = sift(graph);
		if (better(sifted, bestScore)) {
			bestScore = sifted;
			best = snapshot(items);
		}
	}
	restore(items, best);
}
