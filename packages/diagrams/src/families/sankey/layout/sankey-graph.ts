import {
	sankeyColumns,
	sankeyNodeTotals,
	type SankeyDiagram,
	type SankeyNodeTotals,
} from "../document";
import { measure, sankeyFlowText, sankeyNodeText, type Measured } from "./label-text";
import { SANKEY_LABEL_FONT, SANKEY_VALUE_FONT } from "./sankey-metrics";

/** Categorical colors in fixed order, shared with charts: adjacent pairs stay apart for color-vision deficiencies. */
const SANKEY_COLORS = [
	"#2a78d6",
	"#eb6834",
	"#1baf7a",
	"#eda100",
	"#e87ba4",
	"#008300",
	"#6250d6",
	"#e34948",
] as const;

const SANKEY_SINK_COLOR = "#8c826f";
const LABEL_MAX_WIDTH = 170;
const VALUE_MAX_WIDTH = 140;

export interface Item {
	readonly key: string;
	readonly node?: string;
	readonly column: number;
	height: number;
	y: number;
	overhang: number;
}

export interface Segment {
	readonly link: number;
	readonly from: Item;
	readonly to: Item;
	readonly value: number;
	width: number;
}

export interface SankeyGraph {
	readonly diagram: SankeyDiagram;
	readonly totals: ReadonlyMap<string, SankeyNodeTotals>;
	readonly columnOf: ReadonlyMap<string, number>;
	readonly columns: number;
	readonly colorOf: ReadonlyMap<string, string>;
	readonly labelOf: ReadonlyMap<string, Measured>;
	readonly flowText: readonly Measured[];
	/** Ordering rewrites the columns in place. */
	readonly items: Item[][];
	readonly nodeItem: ReadonlyMap<string, Item>;
	readonly segments: readonly Segment[];
	readonly chains: readonly (readonly Segment[])[];
	readonly segmentsInto: ReadonlyMap<Item, readonly Segment[]>;
	readonly segmentsOutOf: ReadonlyMap<Item, readonly Segment[]>;
	readonly gapSegments: readonly (readonly Segment[])[];
	work: number;
}

function nodeColors(diagram: SankeyDiagram, columnOf: ReadonlyMap<string, number>) {
	const sources = new Set(diagram.links.map((link) => link.source));
	const colorOf = new Map<string, string>(
		diagram.nodes
			.filter((node) => sources.has(node.id))
			.map((node, index) => ({ node, index }))
			.toSorted((a, b) => columnOf.get(a.node.id)! - columnOf.get(b.node.id)! || a.index - b.index)
			.map(({ node }, rank) => [node.id, SANKEY_COLORS[rank % SANKEY_COLORS.length]!]),
	);
	for (const node of diagram.nodes)
		colorOf.set(node.id, node.color ?? colorOf.get(node.id) ?? SANKEY_SINK_COLOR);
	return colorOf;
}

export function sankeyGraph(diagram: SankeyDiagram): SankeyGraph {
	const totals = sankeyNodeTotals(diagram);
	const columnOf = sankeyColumns(diagram);
	const columns = Math.max(...columnOf.values()) + 1;
	const labelOf = new Map(
		diagram.nodes.map((node) => [
			node.id,
			measure(
				sankeyNodeText(diagram, node.label, totals.get(node.id)!.total),
				SANKEY_LABEL_FONT,
				LABEL_MAX_WIDTH,
			),
		]),
	);
	const flowText = diagram.links.map((link) =>
		measure(sankeyFlowText(diagram, link), SANKEY_VALUE_FONT, VALUE_MAX_WIDTH),
	);

	const items: Item[][] = Array.from({ length: columns }, () => []);
	const nodeItem = new Map<string, Item>();
	for (const node of diagram.nodes) {
		const item: Item = {
			key: node.id,
			node: node.id,
			column: columnOf.get(node.id)!,
			height: 0,
			y: 0,
			overhang: 0,
		};
		nodeItem.set(node.id, item);
		items[item.column]!.push(item);
	}
	const segments: Segment[] = [];
	const chains: Segment[][] = diagram.links.map((link, index) => {
		const chain: Segment[] = [];
		let from = nodeItem.get(link.source)!;
		const last = nodeItem.get(link.target)!;
		for (let column = from.column + 1; column < last.column; column += 1) {
			const through: Item = { key: `~${index}:${column}`, column, height: 0, y: 0, overhang: 0 };
			items[column]!.push(through);
			chain.push({ link: index, from, to: through, value: link.value, width: 0 });
			from = through;
		}
		chain.push({ link: index, from, to: last, value: link.value, width: 0 });
		segments.push(...chain);
		return chain;
	});
	const segmentsInto = new Map<Item, Segment[]>();
	const segmentsOutOf = new Map<Item, Segment[]>();
	for (const segment of segments) {
		segmentsOutOf.set(segment.from, [...(segmentsOutOf.get(segment.from) ?? []), segment]);
		segmentsInto.set(segment.to, [...(segmentsInto.get(segment.to) ?? []), segment]);
	}
	const gapSegments = Array.from({ length: Math.max(0, columns - 1) }, (_, gap) =>
		segments.filter((segment) => segment.from.column === gap),
	);
	return {
		diagram,
		totals,
		columnOf,
		columns,
		colorOf: nodeColors(diagram, columnOf),
		labelOf,
		flowText,
		items,
		nodeItem,
		segments,
		chains,
		segmentsInto,
		segmentsOutOf,
		gapSegments,
		work: 0,
	};
}
