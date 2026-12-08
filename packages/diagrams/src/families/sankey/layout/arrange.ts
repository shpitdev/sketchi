import { positions } from "./column-order";
import { type Item, type SankeyGraph, type Segment } from "./sankey-graph";
import { NODE_GAP, SANKEY_LABEL_GAP, SANKEY_MIN_BAND, SANKEY_NODE_WIDTH } from "./sankey-metrics";

/** Two labels in one column stay this far apart. */
const LABEL_CLEAR = 4;
/** Least horizontal run of a band's curve between its straight leads. */
const CURVE_RUN = 120;
const CURVE_MAX_RUN = 340;
/** A curve runs at least this many times as far as its steepest band climbs. */
const CURVE_SLOPE = 0.7;
/** Room the title takes above the flow, for the aspect estimate. */
const HEADER_HEIGHT = 60;
/** The tallest column's flow spans this much, more when the diagram would read too wide. */
const BASE_FLOW_HEIGHT = 360;
const MAX_FLOW_HEIGHT = 1_400;
/** Widest aspect the layout aims for before growing taller. */
const TARGET_ASPECT = 2.2;
const RELAX_ITERATIONS = 24;

/** The horizontal plan and band stacking, fixed once the columns are ordered. */
export interface SankeyPlan {
	/** Straight run out of each gap's source column, where a middle column's labels ride. */
	readonly leadOut: readonly number[];
	/** Straight run into each gap's target column, where flow values ride. */
	readonly leadIn: readonly number[];
	/** Width of everything but the curves. */
	readonly fixedWidth: number;
	/** Each item's segments in the order they stack, leaving it and entering it. */
	readonly outSlots: ReadonlyMap<Item, readonly Segment[]>;
	readonly inSlots: ReadonlyMap<Item, readonly Segment[]>;
}

function gapBetween(a: Item, b: Item) {
	return Math.max(NODE_GAP, a.overhang + b.overhang + LABEL_CLEAR);
}

function columnHeight(column: readonly Item[]) {
	return column.reduce(
		(sum, item, index) =>
			sum + item.height + (index > 0 ? gapBetween(column[index - 1]!, item) : 0),
		0,
	);
}

/** Size every band and bar for `scale` pixels per unit of value. */
export function size(graph: SankeyGraph, scale: number) {
	for (const segment of graph.segments)
		segment.width = Math.max(graph.diagram.links[segment.link]!.value * scale, SANKEY_MIN_BAND);
	const sum = (list: readonly Segment[] | undefined) =>
		(list ?? []).reduce((total, segment) => total + segment.width, 0);
	for (const column of graph.items)
		for (const item of column) {
			item.height = Math.max(sum(graph.segmentsInto.get(item)), sum(graph.segmentsOutOf.get(item)));
			const label = item.node === undefined ? undefined : graph.labelOf.get(item.node);
			item.overhang = label ? Math.max(0, (label.height - item.height) / 2) : 0;
		}
}

function nodeLabelWidth(graph: SankeyGraph, column: number) {
	return Math.max(
		0,
		...graph.items[column]!.flatMap((item) =>
			item.node === undefined ? [] : [graph.labelOf.get(item.node)!.width],
		),
	);
}

/**
 * Horizontal plan: labels left of the first column and right of the last; a middle
 * column's labels ride its bands' straight leads out; flow values ride the leads in.
 * Bands stack at each item in the order of the items at their other ends.
 */
export function sankeyPlan(graph: SankeyGraph): SankeyPlan {
	const { columns, diagram, items } = graph;
	const leadOut = Array.from({ length: Math.max(0, columns - 1) }, (_, gap) =>
		gap > 0 ? nodeLabelWidth(graph, gap) + 2 * SANKEY_LABEL_GAP : 0,
	);
	const leadIn = Array.from({ length: Math.max(0, columns - 1) }, (_, gap) => {
		const widths = diagram.links.flatMap((link, index) =>
			graph.columnOf.get(link.target) === gap + 1 ? [graph.flowText[index]!.width] : [],
		);
		return widths.length > 0 ? Math.max(...widths) + 2 * SANKEY_LABEL_GAP : 0;
	});
	const fixedWidth =
		nodeLabelWidth(graph, 0) +
		2 * SANKEY_LABEL_GAP +
		nodeLabelWidth(graph, columns - 1) +
		columns * SANKEY_NODE_WIDTH +
		[...leadOut, ...leadIn].reduce((sum, width) => sum + width, 0);

	const order = positions(items);
	const outSlots = new Map<Item, Segment[]>();
	const inSlots = new Map<Item, Segment[]>();
	const slotOrder = (list: readonly Segment[], end: "from" | "to") =>
		list.toSorted((a, b) => order.get(a[end])! - order.get(b[end])! || a.link - b.link);
	for (const column of items)
		for (const item of column) {
			outSlots.set(item, slotOrder(graph.segmentsOutOf.get(item) ?? [], "to"));
			inSlots.set(item, slotOrder(graph.segmentsInto.get(item) ?? [], "from"));
		}
	return { leadOut, leadIn, fixedWidth, outSlots, inSlots };
}

function offsetIn(slots: readonly Segment[], segment: Segment) {
	let offset = 0;
	for (const slot of slots) {
		if (slot === segment) return offset;
		offset += slot.width;
	}
	return offset;
}

export function sourceTop(plan: SankeyPlan, segment: Segment) {
	return segment.from.y + offsetIn(plan.outSlots.get(segment.from)!, segment);
}

export function targetTop(plan: SankeyPlan, segment: Segment) {
	return segment.to.y + offsetIn(plan.inSlots.get(segment.to)!, segment);
}

/** Keep a column's items in order and apart by their gaps, inside `height`, moving each as little as it can. */
function place(column: readonly Item[], height: number) {
	let y = 0;
	column.forEach((item, index) => {
		if (index > 0) y += gapBetween(column[index - 1]!, item);
		item.y = Math.max(item.y, y);
		y = item.y + item.height;
	});
	let bottom = height;
	for (let index = column.length - 1; index >= 0; index -= 1) {
		const item = column[index]!;
		item.y = Math.min(item.y, bottom - item.height);
		if (index > 0) bottom = item.y - gapBetween(column[index - 1]!, item);
	}
}

/**
 * Vertical placement: center each column, then relax every item toward the bands it
 * joins, keeping the order and the gaps.
 */
function arrange(graph: SankeyGraph, plan: SankeyPlan, height: number) {
	const { items, columns } = graph;
	for (const column of items) {
		let y = (height - columnHeight(column)) / 2;
		column.forEach((item, index) => {
			if (index > 0) y += gapBetween(column[index - 1]!, item);
			item.y = y;
			y += item.height;
		});
	}
	for (let iteration = 0; iteration < RELAX_ITERATIONS; iteration += 1) {
		const alpha = 0.9 ** iteration * 0.8;
		for (let column = 1; column < columns; column += 1) {
			for (const item of items[column]!) {
				const list = graph.segmentsInto.get(item) ?? [];
				const weight = list.reduce((sum, segment) => sum + segment.width, 0);
				if (weight === 0) continue;
				const want =
					list.reduce(
						(sum, segment) =>
							sum +
							segment.width * (sourceTop(plan, segment) - (targetTop(plan, segment) - item.y)),
						0,
					) / weight;
				item.y += (want - item.y) * alpha;
			}
			place(items[column]!, height);
		}
		for (let column = columns - 2; column >= 0; column -= 1) {
			for (const item of items[column]!) {
				const list = graph.segmentsOutOf.get(item) ?? [];
				const weight = list.reduce((sum, segment) => sum + segment.width, 0);
				if (weight === 0) continue;
				const want =
					list.reduce(
						(sum, segment) =>
							sum +
							segment.width * (targetTop(plan, segment) - (sourceTop(plan, segment) - item.y)),
						0,
					) / weight;
				item.y += (want - item.y) * alpha;
			}
			place(items[column]!, height);
		}
	}
	straighten(graph, plan, height);
}

/** A flow passing columns runs as straight as the room between its neighbors allows. */
function straighten(graph: SankeyGraph, plan: SankeyPlan, height: number) {
	for (const chain of graph.chains) {
		if (chain.length < 2) continue;
		const from = sourceTop(plan, chain[0]!);
		const to = targetTop(plan, chain.at(-1)!);
		const first = chain[0]!.from.column;
		const span = chain.at(-1)!.to.column - first;
		for (const segment of chain.slice(1)) {
			const item = segment.from;
			const column = graph.items[item.column]!;
			const index = column.indexOf(item);
			const above = column[index - 1];
			const below = column[index + 1];
			const low = above ? above.y + above.height + gapBetween(above, item) : 0;
			const high = below ? below.y - gapBetween(item, below) - item.height : height - item.height;
			const want = from + ((to - from) * (item.column - first)) / span;
			if (low <= high) item.y = Math.min(high, Math.max(low, want));
		}
	}
}

/** Size, place and space everything for `scale`. */
export function fit(graph: SankeyGraph, plan: SankeyPlan, scale: number, spread = 1) {
	size(graph, scale);
	const height = Math.max(...graph.items.map(columnHeight));
	arrange(graph, plan, height);
	const runs = graph.gapSegments.map(
		(gap) =>
			spread *
			Math.min(
				CURVE_MAX_RUN,
				Math.max(
					CURVE_RUN,
					CURVE_SLOPE *
						Math.max(
							0,
							...gap.map((segment) =>
								Math.abs(sourceTop(plan, segment) - targetTop(plan, segment)),
							),
						),
				),
			),
	);
	const bars = Math.max(
		...graph.items.map((column) => column.reduce((sum, item) => sum + item.height, 0)),
	);
	return { height, runs, bars };
}

/**
 * Vertical scale: the tallest column's bars span the base flow height, and grow
 * while the diagram would read wider than the target aspect. Each curve runs at
 * least as far as its steepest band climbs, so no band turns too sharply.
 */
export function baseScale(graph: SankeyGraph, plan: SankeyPlan) {
	const { diagram } = graph;
	const maxColumnValue = Math.max(
		...graph.items.map((column) =>
			column.reduce((sum, item) => {
				const value = (side: readonly Segment[] | undefined) =>
					(side ?? []).reduce((total, segment) => total + diagram.links[segment.link]!.value, 0);
				return (
					sum + Math.max(value(graph.segmentsInto.get(item)), value(graph.segmentsOutOf.get(item)))
				);
			}, 0),
		),
	);
	let scale = BASE_FLOW_HEIGHT / maxColumnValue;
	for (let pass = 0; pass < 2; pass += 1) {
		const { height, runs, bars } = fit(graph, plan, scale);
		const width = plan.fixedWidth + runs.reduce((sum, run) => sum + run, 0);
		const wanted = width / TARGET_ASPECT - HEADER_HEIGHT;
		if (height >= wanted - 1 || bars >= MAX_FLOW_HEIGHT) break;
		scale *= Math.min(MAX_FLOW_HEIGHT, bars + (wanted - height)) / bars;
	}
	return scale;
}
