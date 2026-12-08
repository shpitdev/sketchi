import { type SankeyDiagram } from "../document";
import { baseScale, fit, sankeyPlan, size, type SankeyPlan } from "./arrange";
import {
	drawBands,
	drawNodes,
	type SankeyLayoutBand,
	type SankeyLayoutNode,
} from "./bars-and-bands";
import { orderColumns, score } from "./column-order";
import { sankeyGraph, type SankeyGraph } from "./sankey-graph";
import { SANKEY_NODE_WIDTH } from "./sankey-metrics";
import { placeValues } from "./value-labels";

const CROWD_GROWTH = 1.4;
const CROWD_RETRIES = 3;
const CROWD_MAX_FLOW_HEIGHT = 1_100;
const CROWD_MAX_TALL = 1.25;
const REFLOW_SPREAD = 1.8;
const REFLOW_MAX_TALL = 3;
const REFLOW_MAX_FLOW_HEIGHT = 2_400;

export interface SankeyLayout {
	readonly nodes: readonly SankeyLayoutNode[];
	readonly bands: readonly SankeyLayoutBand[];
	readonly columns: number;
	readonly crossings: number;
	readonly weightedCrossings: number;
	readonly work: number;
	readonly crowdedValues: number;
	/** A diagram with any does not read; callers reject it. */
	readonly unplacedValues: number;
}

export interface SankeyLayoutOptions {
	readonly ordering?: "optimized" | "authored";
}

interface Drawn {
	readonly nodes: readonly SankeyLayoutNode[];
	readonly bands: readonly SankeyLayoutBand[];
	readonly crowdedValues: number;
	readonly unplacedValues: number;
	readonly bars: number;
	readonly height: number;
	readonly width: number;
}

export function layoutSankeyDiagram(
	diagram: SankeyDiagram,
	options: SankeyLayoutOptions = {},
): SankeyLayout {
	const graph = sankeyGraph(diagram);
	size(graph, 1);
	if (options.ordering !== "authored") orderColumns(graph);
	const { count: crossings, weighted: weightedCrossings } = score(graph);
	const plan = sankeyPlan(graph);
	const scale = baseScale(graph, plan);
	let drawn = settle(graph, plan, scale, 1, CROWD_MAX_TALL, CROWD_MAX_FLOW_HEIGHT);
	if (drawn.unplacedValues > 0) {
		const reflowed = settle(
			graph,
			plan,
			scale,
			REFLOW_SPREAD,
			REFLOW_MAX_TALL,
			REFLOW_MAX_FLOW_HEIGHT,
		);
		if (
			reflowed.unplacedValues < drawn.unplacedValues ||
			(reflowed.unplacedValues === drawn.unplacedValues &&
				reflowed.crowdedValues < drawn.crowdedValues)
		)
			drawn = reflowed;
	}
	return {
		nodes: drawn.nodes,
		bands: drawn.bands,
		columns: graph.columns,
		crossings,
		weightedCrossings,
		work: graph.work,
		crowdedValues: drawn.crowdedValues,
		unplacedValues: drawn.unplacedValues,
	};
}

function settle(
	graph: SankeyGraph,
	plan: SankeyPlan,
	scale: number,
	spread: number,
	maxTall: number,
	maxFlowHeight: number,
): Drawn {
	let current = scale;
	let settled = draw(graph, plan, current, spread);
	for (let retry = 0; retry < CROWD_RETRIES && settled.crowdedValues > 0; retry += 1) {
		const grown = settled.height + settled.bars * (CROWD_GROWTH - 1);
		if (settled.bars * CROWD_GROWTH > maxFlowHeight || grown > settled.width * maxTall) break;
		const next = draw(graph, plan, current * CROWD_GROWTH, spread);
		if (
			next.unplacedValues > settled.unplacedValues ||
			(next.unplacedValues === settled.unplacedValues &&
				next.crowdedValues >= settled.crowdedValues)
		)
			break;
		current *= CROWD_GROWTH;
		settled = next;
	}
	return settled;
}

function draw(graph: SankeyGraph, plan: SankeyPlan, scale: number, spread = 1): Drawn {
	const { runs, bars, height } = fit(graph, plan, scale, spread);
	const columnX: number[] = [];
	let x = 0;
	for (let column = 0; column < graph.columns; column += 1) {
		columnX.push(x);
		if (column < graph.columns - 1)
			x += SANKEY_NODE_WIDTH + plan.leadOut[column]! + runs[column]! + plan.leadIn[column]!;
	}
	const nodes = drawNodes(graph, columnX);
	const values = placeValues(graph, plan, columnX, nodes, drawBands(graph, plan, columnX));
	return {
		nodes,
		bands: values.bands,
		crowdedValues: values.crowded,
		unplacedValues: values.unplaced,
		bars,
		height,
		width: plan.fixedWidth + runs.reduce((sum, run) => sum + run, 0),
	};
}
