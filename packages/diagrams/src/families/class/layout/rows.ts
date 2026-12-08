import { compactRanks } from "../../rank-sequences";

import { type Graph } from "./class-graph";
import { type ClassPlacementOptions } from "./placement-options";
import { BOX_GAP } from "./placement-spacing";

/** Width over height the whole layout aims for. */
const TARGET_ASPECT = 1.6;
/** How much wider than its target a layout may run before its width costs anything. */
const WIDTH_ALLOWANCE = 1.2;
/** A gap between rows as the row search estimates it. */
const ESTIMATED_CHANNEL = 130;
/** Costs, in units of one ideal relationship. */
const PER_SKIPPED_ROW = 2.5;
const BETWEEN_ROWS = 0.3;
const CROWDED_ROW = 1.5;
const OVERFLOW = 1.5;
export const MAX_ROUNDS = 40;

interface Target {
	readonly width: number;
	readonly height: number;
	/** An average box's width with its gap, and height with its channel. */
	readonly column: number;
	readonly unit: number;
}

function targetFor(graph: Graph, aspect = TARGET_ASPECT): Target {
	const area = graph.boxes.reduce(
		(sum, box) => sum + (box.width + BOX_GAP) * (box.height + ESTIMATED_CHANNEL),
		0,
	);
	const widest = Math.max(...graph.boxes.map((box) => box.width));
	const height = Math.sqrt(area / aspect);
	const count = graph.boxes.length;
	return {
		width: Math.max(widest, WIDTH_ALLOWANCE * aspect * height),
		height,
		column: graph.boxes.reduce((sum, box) => sum + box.width + BOX_GAP, 0) / count,
		unit: graph.boxes.reduce((sum, box) => sum + box.height + ESTIMATED_CHANNEL, 0) / count,
	};
}

/** First guess: each class one row below its lowest superclass, superclasses just above their nearest subclass. */
function initialRows(graph: Graph): number[] {
	const n = graph.boxes.length;
	const parents = Array.from({ length: n }, () => [] as number[]);
	const children = Array.from({ length: n }, () => [] as number[]);
	for (const { parent, child } of graph.generalizations) {
		parents[child]!.push(parent);
		children[parent]!.push(child);
	}
	const row = Array.from({ length: n }, () => 0);
	const indegree = parents.map((list) => list.length);
	const queue = indegree.flatMap((count, node) => (count === 0 ? [node] : []));
	const order: number[] = [];
	while (queue.length > 0) {
		const node = queue.shift()!;
		order.push(node);
		for (const child of children[node]!) {
			row[child] = Math.max(row[child]!, row[node]! + 1);
			indegree[child]! -= 1;
			if (indegree[child] === 0) queue.push(child);
		}
	}
	for (const node of order.toReversed())
		if (children[node]!.length > 0)
			row[node] = Math.min(...children[node]!.map((child) => row[child]!)) - 1;
	// A class outside every hierarchy starts in the row of the class it links to most.
	const placed = new Set(graph.generalizations.flatMap(({ parent, child }) => [parent, child]));
	if (placed.size === 0 && graph.others.length > 0) placed.add(graph.others[0]!.a);
	for (let pass = 0; pass < n && placed.size < n; pass += 1)
		for (const { a, b } of graph.others) {
			if (placed.has(a) === placed.has(b)) continue;
			const [known, unknown] = placed.has(a) ? [a, b] : [b, a];
			row[unknown] = row[known]!;
			placed.add(unknown);
		}
	const lowest = Math.min(...row);
	return row.map((value) => value - lowest);
}

function rowCost(
	graph: Graph,
	row: readonly number[],
	target: Target,
	between: number,
	wholeBelow: number,
): number {
	let cost = 0;
	for (const { parent, child } of graph.generalizations) {
		const span = row[child]! - row[parent]!;
		if (span < 1) return Infinity;
		cost += PER_SKIPPED_ROW * (span - 1);
	}
	const flat = graph.boxes.map(() => 0);
	for (const { a, b, whole } of graph.others) {
		const span = Math.abs(row[a]! - row[b]!);
		if (span === 0) {
			flat[a]! += 1;
			flat[b]! += 1;
		} else cost += between + PER_SKIPPED_ROW * (span - 1);
		if (whole && row[a]! > row[b]!) cost += wholeBelow;
	}
	// A class has two sides for neighbors in its row; a third must reach around one,
	// and so must one link of a ring of neighbors, which a row lays out only as a line.
	for (const count of flat) cost += CROWDED_ROW * Math.max(0, count - 2);
	const joined = graph.boxes.map((_, node) => node);
	const root = (node: number): number =>
		joined[node] === node ? node : (joined[node] = root(joined[node]!));
	for (const { a, b } of graph.others) {
		if (row[a] !== row[b]) continue;
		const [p, q] = [root(a), root(b)];
		if (p === q) cost += CROWDED_ROW;
		else joined[p] = q;
	}
	const widths = new Map<number, number>();
	const heights = new Map<number, number>();
	for (const [node, box] of graph.boxes.entries()) {
		const at = row[node]!;
		widths.set(at, (widths.get(at) ?? -BOX_GAP) + box.width + BOX_GAP);
		heights.set(at, Math.max(heights.get(at) ?? 0, box.height));
	}
	for (const width of widths.values()) {
		const excess = Math.max(0, width - target.width) / target.column;
		cost += OVERFLOW * excess * excess;
	}
	const height =
		[...heights.values()].reduce((sum, value) => sum + value, 0) +
		ESTIMATED_CHANNEL * Math.max(0, heights.size - 1);
	const taller = Math.max(0, height - target.height * WIDTH_ALLOWANCE) / target.unit;
	return cost + OVERFLOW * taller * taller;
}

/** Move one class at a time to the row that lowers the cost most, until none does. */
export function assignRows(graph: Graph, options: ClassPlacementOptions): number[] {
	const target = targetFor(graph, options.aspect);
	const between = options.between ?? BETWEEN_ROWS;
	const wholeBelow = options.wholeBelow ?? 0;
	const row = initialRows(graph);
	const neighbors = graph.boxes.map(() => new Set<number>());
	for (const { parent, child } of graph.generalizations) {
		neighbors[parent]!.add(child);
		neighbors[child]!.add(parent);
	}
	for (const { a, b } of graph.others) {
		neighbors[a]!.add(b);
		neighbors[b]!.add(a);
	}
	const visitOrder = graph.boxes
		.map((_, node) => node)
		.sort((a, b) => neighbors[b]!.size - neighbors[a]!.size || a - b);
	let cost = rowCost(graph, row, target, between, wholeBelow);
	const children = graph.boxes.map(() => [] as number[]);
	for (const { parent, child } of graph.generalizations) children[parent]!.push(child);
	const hierarchies = options.hierarchies
		? visitOrder.flatMap((node) => {
				if (children[node]!.length === 0) return [];
				const members = new Set([node]);
				for (const member of members) for (const child of children[member]!) members.add(child);
				return [[...members]];
			})
		: [];
	for (let round = 0; round < MAX_ROUNDS; round += 1) {
		let improved = false;
		for (const members of hierarchies)
			for (const delta of [-1, 1]) {
				for (const member of members) row[member]! += delta;
				const next = rowCost(graph, row, target, between, wholeBelow);
				if (next < cost - 1e-9) {
					cost = next;
					improved = true;
				} else for (const member of members) row[member]! -= delta;
			}
		for (const node of visitOrder) {
			const current = row[node]!;
			const candidates = new Set([current - 1, current + 1, current + 2]);
			for (const other of neighbors[node]!)
				for (const delta of [-1, 0, 1]) candidates.add(row[other]! + delta);
			if (neighbors[node]!.size === 0) for (const value of row) candidates.add(value);
			candidates.delete(current);
			let best = current;
			for (const candidate of [...candidates].sort((a, b) => a - b)) {
				row[node] = candidate;
				const next = rowCost(graph, row, target, between, wholeBelow);
				if (next < cost - 1e-9) [best, cost] = [candidate, next];
			}
			row[node] = best;
			if (best !== current) improved = true;
		}
		if (!improved) break;
	}
	return compactRanks(row);
}
