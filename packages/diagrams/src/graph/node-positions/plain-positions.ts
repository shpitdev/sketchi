import { type CanvasShapeElement as NodeSceneElement } from "@sketchi/drawing";
import { PADDING } from "../measure";
import { HORIZONTAL_GAP, PORT_SPACING, portKey, ROUTE_STUB_LENGTH } from "../port-geometry";
import {
	type FlowGraph,
	type RankedFlow,
	rankOrder,
	flowEdges,
	type GraphLayout,
	type LayeredOrder,
} from "../topology";
import {
	type LayoutDirection,
	type RankMetric,
	type Arrangement,
	type PositionedLayout,
	type Wrap,
} from "../layout-types";
import { BAND_GAP, PLAIN_ARRANGEMENT } from "../plain-arrangement";
import { rankLayout } from "./rank-layout";

function bandsUnder(
	flow: FlowGraph,
	bands: readonly (readonly { index: number; metric: RankMetric }[])[],
	gapAfter: readonly number[],
	bandOf: ReadonlyMap<string, number>,
): number[] {
	const end = new Map<string, number>();
	const lengths = bands.map((band) => {
		let offset = 0;
		for (const { index, metric } of band) {
			for (const shape of metric.shapes) end.set(shape.nodeId, offset + metric.depth);
			offset += metric.depth + gapAfter[index]!;
		}
		return offset - gapAfter[band.at(-1)!.index]!;
	});
	const longest = Math.max(...lengths);
	const shifts = [0];
	for (let band = 1; band < bands.length; band += 1) {
		const entries = flowEdges(flow).flatMap((edge) =>
			bandOf.get(edge.source) === band - 1 && bandOf.get(edge.target) === band
				? [end.get(edge.source)! + shifts[band - 1]! - lengths[band]!]
				: [],
		);
		shifts.push(Math.max(0, Math.min(Math.max(0, ...entries), longest - lengths[band]!)));
	}
	return shifts;
}

const SKIP_LANE_WEIGHT = 8;

const SKIP_LANE_SWEEPS = 4;

/**
 * Least-squares places along a line for items kept in order and at least
 * `gaps[i]` apart from the next, each pulled toward its `wanted` place by its
 * weight: pool-adjacent-violators over places shifted by the gaps before them.
 */
function orderedFit(
	wanted: readonly number[],
	weights: readonly number[],
	gaps: readonly number[],
): number[] {
	const before = wanted.map((_, index) => gaps.slice(0, index).reduce((sum, gap) => sum + gap, 0));
	const blocks: { value: number; weight: number; count: number }[] = [];
	for (const [index, value] of wanted.entries()) {
		let block = { value: value - before[index]!, weight: weights[index]!, count: 1 };
		while (blocks.length > 0 && blocks.at(-1)!.value >= block.value) {
			const last = blocks.pop()!;
			const weight = last.weight + block.weight;
			block = {
				value: (last.value * last.weight + block.value * block.weight) / weight,
				weight,
				count: last.count + block.count,
			};
		}
		blocks.push(block);
	}
	return blocks
		.flatMap((block) => Array.from({ length: block.count }, () => block.value))
		.map((value, index) => value + before[index]!);
}

/**
 * Where each node's middle sits across the flow when every line that passes a
 * rank on its way to a later one keeps a lane there (Arrangement.skipLanes):
 * the ranks keep their layered order, passing lines among their nodes, and
 * each node and lane is pulled toward the nodes and lanes it links to in the
 * ranks beside it, a lane more strongly, so a long line runs straight past the
 * ranks it skips instead of around them.
 */
function skipLaneCenters(
	layered: LayeredOrder,
	rankMetrics: readonly RankMetric[],
	breadthOf: (shape: NodeSceneElement) => number,
	gapBetween: (left: NodeSceneElement, right: NodeSceneElement) => number,
	laneGap: (shape: NodeSceneElement, side: "low" | "high") => number,
	anchors: ReadonlyMap<string, string>,
): Map<string, number> {
	const shapes = new Map(
		rankMetrics.flatMap((metric) => metric.shapes.map((shape) => [shape.nodeId, shape] as const)),
	);
	const ranks = rankMetrics.map((metric) => {
		const ids = (layered.full.get(metric.rank) ?? []).filter(
			(id) => shapes.has(id) || layered.virtual.has(id),
		);
		// Nodes the layered order lost (none, normally) keep their rank's order at its end.
		return [...ids, ...metric.shapes.map((s) => s.nodeId).filter((id) => !ids.includes(id))];
	});
	const size = (id: string) => (shapes.has(id) ? breadthOf(shapes.get(id)!) : 0);
	const gap = (left: string, right: string) => {
		const [a, b] = [shapes.get(left), shapes.get(right)];
		const lane = HORIZONTAL_GAP / 2;
		const between =
			a && b
				? gapBetween(a, b)
				: a
					? Math.max(lane, laneGap(a, "high"))
					: b
						? Math.max(lane, laneGap(b, "low"))
						: ROUTE_STUB_LENGTH;
		return size(left) / 2 + between + size(right) / 2;
	};
	const gaps = ranks.map((ids) => ids.slice(1).map((id, index) => gap(ids[index]!, id)));
	const center = new Map<string, number>();
	for (const [index, ids] of ranks.entries()) {
		const total = gaps[index]!.reduce((sum, value) => sum + value, 0);
		let at = -total / 2;
		for (const [position, id] of ids.entries()) {
			center.set(id, at);
			at += gaps[index]![position] ?? 0;
		}
	}
	const above = new Map<string, string[]>();
	const below = new Map<string, string[]>();
	for (const pairs of layered.links.values())
		for (const [upper, lower] of pairs) {
			below.set(upper, [...(below.get(upper) ?? []), lower]);
			above.set(lower, [...(above.get(lower) ?? []), upper]);
		}
	// A node follows the nodes it links to, and a lane only where it links to
	// none, so a line's lane never draws its ends off their own column.
	const pulls = (id: string, neighbors: ReadonlyMap<string, readonly string[]>) => {
		const around = (neighbors.get(id) ?? []).filter((other) => center.has(other));
		const nodes = around.filter((other) => !layered.virtual.has(other));
		return layered.virtual.has(id) || nodes.length === 0 ? around : nodes;
	};
	const settle = (index: number, neighbors: ReadonlyMap<string, readonly string[]>) => {
		const ids = ranks[index]!;
		const wanted = ids.map((id) => {
			const anchor = anchors.get(id);
			if (anchor !== undefined && center.has(anchor)) return center.get(anchor)!;
			const around = pulls(id, neighbors);
			return around.length > 0
				? around.reduce((sum, other) => sum + center.get(other)!, 0) / around.length
				: center.get(id)!;
		});
		const weights = ids.map((id) =>
			layered.virtual.has(id) ? SKIP_LANE_WEIGHT : pulls(id, neighbors).length > 0 ? 1 : 0.01,
		);
		const placed = orderedFit(wanted, weights, gaps[index]!);
		ids.forEach((id, position) => center.set(id, placed[position]!));
	};
	for (let sweep = 0; sweep < SKIP_LANE_SWEEPS; sweep += 1) {
		for (let index = 1; index < ranks.length; index += 1) settle(index, above);
		for (let index = ranks.length - 2; index >= 0; index -= 1) settle(index, below);
	}
	return center;
}

interface NodePlacement {
	readonly flow: RankedFlow;
	readonly ranked: ReturnType<typeof rankLayout>;
	readonly wrap: Wrap;
	readonly compactGaps: Arrangement["compactGaps"];
	readonly widenGaps: Arrangement["widenGaps"];
	readonly centers: ReadonlyMap<string, number>;
	readonly lanes: SkipLanesAcross | undefined;
}

interface SkipLanesAcross {
	readonly layered: LayeredOrder;
	readonly across: ReadonlyMap<string, number>;
	readonly acrossLow: number;
}

/**
 * `centers` holds, by unit id, how far a zone block's members sit across the
 * flow from the block's middle, where its header strip (or a side widened for
 * its name) pushes them. A block alone in its rank is placed by its members, so
 * a flow running through nested zones stays straight.
 * With `skipLaneAt`, each skipping line's lane across the flow is recorded
 * there by edge id (Arrangement.skipLanes).
 */
export function positionNodes(
	flow: RankedFlow,
	direction: LayoutDirection,
	minimumSizes: ReadonlyMap<string, { width: number; height: number }> = new Map(),
	stubReach: ReadonlyMap<string, number> = new Map(),
	{
		compactGaps,
		reorder,
		skipLanes,
		spreadFacing,
		throughBlocks,
		widenGaps,
		wrap,
	}: Arrangement = PLAIN_ARRANGEMENT,
	centers: ReadonlyMap<string, number> = new Map(),
	skipLaneAt?: Map<string, number>,
): NodeSceneElement[] {
	const lanesAcross = skipLanes === true && wrap.continuations.size === 0;
	const ranked = rankLayout(
		flow,
		direction,
		minimumSizes,
		stubReach,
		reorder || lanesAcross,
		spreadFacing,
		lanesAcross,
		throughBlocks,
	);
	const lanes = lanesAcross ? skipLanesAcross(flow, ranked, stubReach, throughBlocks) : undefined;
	if (lanes && skipLaneAt) recordSkipLanes(lanes, skipLaneAt);
	const positioned = placeBands({ centers, compactGaps, flow, lanes, ranked, widenGaps, wrap });
	return mirrored(direction, positioned);
}

function skipLanesAcross(
	flow: RankedFlow,
	ranked: ReturnType<typeof rankLayout>,
	stubReach: ReadonlyMap<string, number>,
	throughBlocks: boolean | undefined,
): SkipLanesAcross | undefined {
	const { feedbackEdges, gapBetween, highSide, lowSide, rankMetrics, vertical } = ranked;
	const layered = rankOrder(flow, throughBlocks).sifted;
	const sources = new Map(flowEdges(flow).map((edge) => [edge.id, edge.source]));
	if (!layered) return undefined;
	const across = skipLaneCenters(
		layered,
		rankMetrics,
		(shape) => (vertical ? shape.width : shape.height),
		gapBetween,
		(shape, side) =>
			(stubReach.get(portKey(shape.nodeId, side === "low" ? lowSide : highSide)) ?? 0) +
			PORT_SPACING,
		new Map(
			[...layered.virtual].flatMap((id) => {
				const edgeId = id.split("\u0000")[1]!;
				return feedbackEdges.has(edgeId) ? [] : [[id, sources.get(edgeId)!] as const];
			}),
		),
	);
	const acrossLow = Math.min(
		...rankMetrics.flatMap((metric) =>
			metric.shapes.map(
				(shape) => across.get(shape.nodeId)! - (vertical ? shape.width : shape.height) / 2,
			),
		),
		...[...layered.virtual].flatMap((id) =>
			across.has(id) ? [across.get(id)! - HORIZONTAL_GAP / 2] : [],
		),
	);
	return { across, acrossLow, layered };
}

function recordSkipLanes(
	{ across, acrossLow, layered }: SkipLanesAcross,
	skipLaneAt: Map<string, number>,
): void {
	const places = new Map<string, number[]>();
	for (const id of layered.virtual) {
		const at = across.get(id);
		const edgeId = id.split("\u0000")[1]!;
		if (at !== undefined) places.set(edgeId, [...(places.get(edgeId) ?? []), at]);
	}
	for (const [edgeId, at] of places)
		skipLaneAt.set(
			edgeId,
			PADDING + at.reduce((sum, value) => sum + value, 0) / at.length - acrossLow,
		);
}

function placeBands(placement: NodePlacement): NodeSceneElement[] {
	const { centers, compactGaps, flow, lanes, widenGaps, wrap } = placement;
	const { gapAfter, gapBetween, highSide, lowSide, rankMetrics, reachOf, vertical } =
		placement.ranked;
	const across = lanes?.across;
	const acrossLow = lanes?.acrossLow ?? 0;
	const bands: { index: number; metric: RankMetric }[][] = [];
	for (const [index, metric] of rankMetrics.entries()) {
		const band = wrap.bandOf.get(metric.shapes[0]!.nodeId) ?? 0;
		(bands[band] ??= []).push({ index, metric });
	}
	const positioned: NodeSceneElement[] = [];
	const bandShift = wrap.under ? bandsUnder(flow, bands, gapAfter, wrap.bandOf) : [];
	let bandOffset = PADDING;
	for (const [bandIndex, band] of bands.entries()) {
		const bandBreadth = Math.max(...band.map(({ metric }) => metric.breadth));
		let rankOffset = PADDING + (bandShift[bandIndex] ?? 0);
		for (const { index, metric } of band) {
			const [alone] = metric.shapes.length === 1 ? metric.shapes : [];
			let breadthOffset =
				bandOffset +
				Math.max(0, bandBreadth - metric.breadth) / 2 -
				(alone ? (centers.get(alone.nodeId) ?? 0) : 0);

			for (const [shapeIndex, shape] of metric.shapes.entries()) {
				const next = metric.shapes[shapeIndex + 1];
				if (across)
					breadthOffset =
						bandOffset +
						across.get(shape.nodeId)! -
						acrossLow -
						(vertical ? shape.width : shape.height) / 2;
				if (vertical) {
					positioned.push({
						...shape,
						x: breadthOffset,
						y: rankOffset + Math.max(0, metric.depth - shape.height) / 2,
					});
					breadthOffset += shape.width;
				} else {
					positioned.push({
						...shape,
						x: rankOffset + Math.max(0, metric.depth - shape.width) / 2,
						y: breadthOffset,
					});
					breadthOffset += shape.height;
				}
				if (next) breadthOffset += gapBetween(shape, next);
			}
			rankOffset +=
				metric.depth +
				Math.min(compactGaps?.get(index) ?? Infinity, gapAfter[index]!) +
				(widenGaps?.get(index) ?? 0);
		}
		const next = bands[bandIndex + 1];
		if (next)
			bandOffset +=
				bandBreadth +
				Math.max(
					BAND_GAP,
					reachOf(
						band.flatMap(({ metric }) => metric.shapes),
						highSide,
					) +
						reachOf(
							next.flatMap(({ metric }) => metric.shapes),
							lowSide,
						) +
						2 * ROUTE_STUB_LENGTH,
				);
	}
	return positioned;
}

function mirrored(direction: LayoutDirection, positioned: NodeSceneElement[]): NodeSceneElement[] {
	if (direction === "BT") {
		const totalHeight = Math.max(...positioned.map((shape) => shape.y + shape.height));
		return positioned.map((shape) => ({
			...shape,
			y: PADDING + totalHeight - shape.y - shape.height,
		}));
	}

	if (direction === "RL") {
		const totalWidth = Math.max(...positioned.map((shape) => shape.x + shape.width));
		return positioned.map((shape) => ({
			...shape,
			x: PADDING + totalWidth - shape.x - shape.width,
		}));
	}

	return positioned;
}

export function positionPlainNodes(
	layoutGraph: GraphLayout,
	minimumSizes: ReadonlyMap<string, { width: number; height: number }>,
	stubReach: ReadonlyMap<string, number>,
	arrangement: Arrangement,
): PositionedLayout {
	const diagram = layoutGraph.input;
	const skipLaneAt = new Map<string, number>();
	const nodes = positionNodes(
		layoutGraph.ranks!,
		diagram.layout.direction,
		minimumSizes,
		stubReach,
		arrangement,
		new Map(),
		skipLaneAt,
	);
	return skipLaneAt.size > 0 ? { nodes, skipLaneAt } : { nodes };
}
