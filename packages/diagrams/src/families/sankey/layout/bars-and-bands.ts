import { sourceTop, targetTop, type SankeyPlan } from "./arrange";
import { curvePoint, type Point, type SankeyBox } from "./geometry";
import { type SankeyText } from "./label-text";
import { type SankeyGraph, type Segment } from "./sankey-graph";
import { SANKEY_LABEL_FONT, SANKEY_LABEL_GAP, SANKEY_NODE_WIDTH } from "./sankey-metrics";

/** A middle column's label knockout reaches this far past its text on each side. */
const KNOCKOUT_PAD = 3;
/** A ribbon polygon keeps under the canvas point limit. */
const MAX_RIBBON_POINTS = 250;

export interface SankeyLayoutNode {
	readonly id: string;
	readonly label: string;
	readonly color: string;
	readonly column: number;
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
	readonly inflow: number;
	readonly outflow: number;
	readonly total: number;
	readonly text: SankeyText;
	/**
	 * A paper-coloured box behind a middle column's label, which sits on the straight
	 * leads of the node's own bands, so they fade under the text.
	 */
	readonly knockout?: SankeyBox;
}

export interface SankeyLayoutBand {
	/** The link's index in the diagram. */
	readonly index: number;
	readonly source: string;
	readonly target: string;
	readonly value: number;
	/** Drawn thickness, the same at both ends and along every column it passes. */
	readonly width: number;
	readonly color: string;
	/** Top of the band where it leaves its source and where it enters its target. */
	readonly sourceTop: number;
	readonly targetTop: number;
	/** Closed outline: the top edge from source to target, then the bottom edge back. */
	readonly points: readonly { readonly x: number; readonly y: number }[];
	/** The flow's value, under its label when it has one. */
	readonly text: SankeyText;
	/** A leader from the band to its value, when no clear spot sits beside the band. */
	readonly leader?: readonly [Point, Point];
}

export function round(value: number): number {
	return Math.round(value * 100) / 100;
}

export type DrawnBand = Omit<SankeyLayoutBand, "text" | "leader">;

/** Bars and their labels. */
export function drawNodes(graph: SankeyGraph, columnX: readonly number[]): SankeyLayoutNode[] {
	const { columns } = graph;
	return graph.diagram.nodes.map((node) => {
		const item = graph.nodeItem.get(node.id)!;
		const label = graph.labelOf.get(node.id)!;
		const barX = columnX[item.column]!;
		const centerY = item.y + item.height / 2;
		const top = centerY - label.height / 2;
		const align = item.column === 0 && columns > 1 ? "right" : "left";
		const left =
			align === "right"
				? barX - SANKEY_LABEL_GAP - label.width
				: barX + SANKEY_NODE_WIDTH + SANKEY_LABEL_GAP;
		const total = graph.totals.get(node.id)!;
		const box = { left, top, right: left + label.width, bottom: top + label.height };
		// Only a middle column's label rides its node's own bands out; a sink has none.
		const middle =
			item.column > 0 &&
			item.column < columns - 1 &&
			(graph.segmentsOutOf.get(item)?.length ?? 0) > 0;
		return {
			...(middle
				? {
						knockout: {
							left: box.left - KNOCKOUT_PAD,
							top: box.top,
							right: box.right + KNOCKOUT_PAD,
							bottom: box.bottom,
						},
					}
				: {}),
			id: node.id,
			label: node.label,
			color: graph.colorOf.get(node.id)!,
			column: item.column,
			x: round(barX),
			y: round(item.y),
			width: SANKEY_NODE_WIDTH,
			height: round(Math.max(item.height, 0.5)),
			inflow: total.inflow,
			outflow: total.outflow,
			total: total.total,
			text: {
				...label,
				fontSize: SANKEY_LABEL_FONT,
				align,
				box,
			},
		};
	});
}

/** Curve samples per gap, so a ribbon crossing `gaps` gaps keeps under the point limit. */
function ribbonSamples(gaps: number) {
	return Math.max(6, Math.min(20, Math.floor((MAX_RIBBON_POINTS / 2 - 6 * gaps) / gaps)));
}

/** One edge of a band's ribbon, `offset` below its top, through every column it crosses. */
function bandEdge(
	plan: SankeyPlan,
	columnX: readonly number[],
	chain: readonly Segment[],
	offset: number,
): Point[] {
	const points: Point[] = [];
	const steps = ribbonSamples(chain.length);
	for (const segment of chain) {
		const gap = segment.from.column;
		const x0 = columnX[gap]! + SANKEY_NODE_WIDTH;
		const x1 = columnX[gap + 1]!;
		const y0 = sourceTop(plan, segment) + offset;
		const y1 = targetTop(plan, segment) + offset;
		const curveStart = x0 + plan.leadOut[gap]!;
		const curveEnd = x1 - plan.leadIn[gap]!;
		if (points.length === 0) points.push({ x: x0, y: y0 });
		if (curveStart > x0) points.push({ x: curveStart, y: y0 });
		for (let step = 1; step <= steps; step += 1)
			points.push(curvePoint(curveStart, y0, curveEnd, y1, step / steps));
		if (curveEnd < x1) points.push({ x: x1, y: y1 });
		// A flow passing a column runs straight across it.
		if (segment.to.node === undefined) points.push({ x: x1 + SANKEY_NODE_WIDTH, y: y1 });
	}
	return points.map((point) => ({ x: round(point.x), y: round(point.y) }));
}

/** Bands: one closed outline per flow through every column it crosses. */
export function drawBands(
	graph: SankeyGraph,
	plan: SankeyPlan,
	columnX: readonly number[],
): DrawnBand[] {
	return graph.diagram.links.map((link, index) => {
		const chain = graph.chains[index]!;
		const width = chain[0]!.width;
		const top = bandEdge(plan, columnX, chain, 0);
		const bottom = bandEdge(plan, columnX, chain, width);
		return {
			index,
			source: link.source,
			target: link.target,
			value: link.value,
			width: round(width),
			color: graph.colorOf.get(link.source)!,
			sourceTop: round(sourceTop(plan, chain[0]!)),
			targetTop: round(targetTop(plan, chain.at(-1)!)),
			points: [...top, ...bottom.toReversed()],
		};
	});
}
