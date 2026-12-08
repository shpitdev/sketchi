import { type GraphInput, type GraphEdge } from "../graph-input";
import { branches, branchLabelMetrics } from "../measure";
import { ROUTE_STUB_LENGTH } from "../port-geometry";
import {
	type RankedFlow,
	flowEdges,
	type GraphLayout,
	type GroupStructure,
	type GroupLevel,
	groupUnitId,
} from "../topology";
import {
	type LayoutDirection,
	type Wrap,
	type Arrangement,
	type ZoneWrapOptions,
	type PositionedLayout,
	type LayoutEdge,
} from "../layout-types";
import { exportAspect } from "../layout-defects";
import { boundsOf, groupBlocks } from "../containers";
import { BAND_GAP, MAX_BANDS, NO_WRAP, WRAP_TARGET_ASPECT } from "../plain-arrangement";
import { rankLayout } from "./rank-layout";
import { TOP_LEVEL } from "./grouped-positions";
import { positionLayout } from "./node-positions";

const WRAP_MIN_RANKS = 5;

/** A flow wraps when it runs at least this many times longer than it is broad... */
export const WRAP_EXTREME_ASPECT = 4;

export const WRAP_MIN_LENGTH = 1200;

export const FITTED_LONG_SIDE = 2000;

/**
 * A column short of 4:1 whose text fits a screen at 14 px or more wraps only
 * when each new column is at least this much of the longest, so no short
 * column sits beside a long one, reached by a connector across empty space.
 */
export const WRAP_MIN_COLUMN_TEXT = 14;

export const WRAP_COLUMN_BALANCE = 0.6;

interface WrapMeasures extends Pick<
	ReturnType<typeof rankLayout>,
	"feedbackEdges" | "gapAfter" | "rankByNodeId" | "rankMetrics" | "vertical"
> {
	readonly flow: RankedFlow;
	readonly balance: number;
	readonly zone: ZoneWrapOptions | undefined;
	readonly last: number;
}

interface WrapPlanning extends WrapMeasures {
	readonly continuationAfter: ReadonlyMap<number, string>;
	readonly skippingAfter: ReadonlySet<number>;
	readonly edgesById: ReadonlyMap<string, LayoutEdge>;
	readonly ends: readonly number[];
	readonly minimum: number;
}

type Partition = { ends: number[]; longest: number; squares: number };

/**
 * Bands for a flow whose single row or column is too long for its breadth,
 * cutting only where exactly one forward edge joins a rank to the next. No loop
 * or skipping edge spans a cut, so each band holds whole branches and the next
 * band starts at a single node. Orthogonal routing only: a straight continuation
 * would cut through the band it skips back across.
 *
 * One level of a zoned flow wraps the same way, its zones whole ranks of it.
 * There a cut may carry several edges, each joining the two ranks it separates,
 * since zoned routes are searched around every zone rather than run in one lane.
 * With `skips`, a cut that one edge joins may also carry forward edges that skip
 * ranks, each across that cut alone.
 */
export function planWrap(
	flow: RankedFlow,
	layout: GraphInput["layout"],
	reorder: boolean,
	balance = 0,
	zone?: ZoneWrapOptions,
): Wrap {
	// A band cut must not split a group: a grouped flow wraps by level instead
	// (planZoneWraps).
	if (layout.edgeRouting !== "orthogonal") return NO_WRAP;
	const measures = wrapMeasures(flow, layout.direction, reorder, balance, zone);
	const { last } = measures;
	const natural = exportAspect(flowLength(measures, 0, last), breadth(measures, 0, last));
	if (
		weightedRanks(measures, 0, last) < WRAP_MIN_RANKS ||
		flowLength(measures, 0, last) <= breadth(measures, 0, last)
	)
		return NO_WRAP;

	const cuts = continuationCuts(measures);
	// Band ends: a clean cut or the last rank, the first past every unit that
	// stays in the first band. Each band keeps at least two ranks; a zoned band
	// hangs under the steps that reach it, so it may hold one.
	const planning: WrapPlanning = {
		...measures,
		...cuts,
		edgesById: new Map(flowEdges(flow).map((edge) => [edge.id, edge])),
		ends: bandEnds(measures, cuts.continuationAfter),
		minimum: zone ? 1 : 2,
	};
	const chosen = chooseBands(planning);
	if (!chosen || chosen.aspect >= natural) return NO_WRAP;
	return wrapOfBands(planning, chosen);
}

function wrapMeasures(
	flow: RankedFlow,
	direction: LayoutDirection,
	reorder: boolean,
	balance: number,
	zone: ZoneWrapOptions | undefined,
): WrapMeasures {
	const { feedbackEdges, gapAfter, rankByNodeId, rankMetrics, vertical } = rankLayout(
		flow,
		direction,
		zone?.sizes ?? new Map(),
		new Map(),
		reorder,
	);
	return {
		balance,
		feedbackEdges,
		flow,
		gapAfter,
		last: rankMetrics.length - 1,
		rankByNodeId,
		rankMetrics,
		vertical,
		zone,
	};
}

function flowLength(measures: WrapMeasures, from: number, to: number): number {
	return (
		measures.rankMetrics.slice(from, to + 1).reduce((sum, metric) => sum + metric.depth, 0) +
		measures.gapAfter.slice(from, to).reduce((sum, gap) => sum + gap, 0)
	);
}

function breadth(measures: WrapMeasures, from: number, to: number): number {
	return Math.max(...measures.rankMetrics.slice(from, to + 1).map((metric) => metric.breadth));
}

function rankWeight(measures: WrapMeasures, index: number): number {
	return Math.max(
		...measures.rankMetrics[index]!.shapes.map(
			(shape) => measures.zone?.weights.get(shape.nodeId) ?? 1,
		),
	);
}

function weightedRanks(measures: WrapMeasures, from: number, to: number): number {
	let sum = 0;
	for (let index = from; index <= to; index += 1) sum += rankWeight(measures, index);
	return sum;
}

function rankOf(measures: WrapMeasures, nodeId: string): number {
	return measures.rankByNodeId.get(nodeId) ?? 0;
}

function continuationCuts(measures: WrapMeasures): {
	continuationAfter: Map<number, string>;
	skippingAfter: Set<number>;
} {
	const { feedbackEdges, flow, zone } = measures;
	const nodeKinds = new Map(flow.nodes.map((node) => [node.id, node.kind]));
	const continuationAfter = new Map<number, string>();
	const skippingAfter = new Set<number>();
	for (const [index, metric] of measures.rankMetrics.entries()) {
		const spanning = flowEdges(flow).filter(
			(edge) =>
				Math.min(rankOf(measures, edge.source), rankOf(measures, edge.target)) <= metric.rank &&
				Math.max(rankOf(measures, edge.source), rankOf(measures, edge.target)) > metric.rank,
		);
		const joins = (edge: GraphEdge) =>
			rankOf(measures, edge.source) === metric.rank &&
			rankOf(measures, edge.target) === metric.rank + 1;
		// A cut may also carry a forward edge that skips ranks, as a cached page's
		// line to a response past the private subnet: its line is searched around
		// the zones like any other, so long as it crosses no other cut.
		const edge = spanning.find(joins);
		if (
			(zone ? spanning.length >= 1 : spanning.length === 1) &&
			edge &&
			spanning.every(
				(candidate) =>
					!feedbackEdges.has(candidate.id) &&
					(zone?.skips
						? rankOf(measures, candidate.source) < rankOf(measures, candidate.target)
						: joins(candidate)) &&
					!branches(nodeKinds.get(candidate.source)),
			)
		) {
			continuationAfter.set(index, edge.id);
			if (!spanning.every(joins)) skippingAfter.add(index);
		}
	}
	return { continuationAfter, skippingAfter };
}

function spansCuts(measures: WrapMeasures, from: number, to: number): boolean {
	return (
		measures.zone?.skips === true &&
		flowEdges(measures.flow).some(
			(edge) =>
				Math.min(rankOf(measures, edge.source), rankOf(measures, edge.target)) <=
					measures.rankMetrics[from]!.rank &&
				Math.max(rankOf(measures, edge.source), rankOf(measures, edge.target)) >
					measures.rankMetrics[to]!.rank,
		)
	);
}

function bandLength(planning: WrapPlanning, from: number, to: number): number {
	const edge = planning.edgesById.get(planning.continuationAfter.get(to) ?? "");
	const metrics = edge?.label ? branchLabelMetrics(edge) : undefined;
	const departure =
		to === planning.last
			? 0
			: Math.max(
					ROUTE_STUB_LENGTH,
					metrics
						? planning.vertical
							? Math.max(40, metrics.height + 24)
							: metrics.width + 16
						: 0,
				);
	return flowLength(planning, from, to) + (from > 0 ? ROUTE_STUB_LENGTH : 0) + departure;
}

function bandEnds(
	measures: WrapMeasures,
	continuationAfter: ReadonlyMap<number, string>,
): number[] {
	const firstEnd = Math.max(
		-1,
		...measures.rankMetrics.flatMap((metric, index) =>
			metric.shapes.some((shape) => measures.zone?.firstBand?.has(shape.nodeId)) ? [index] : [],
		),
	);
	return [...continuationAfter.keys(), measures.last]
		.filter((end) => end >= firstEnd)
		.sort((a, b) => a - b);
}

// An even wrap keeps every band at least `balance` of the longest, so no band
// stands short beside a long one with empty space past its end.
function evenPartition(planning: WrapPlanning, bands: number): Partition | undefined {
	const { balance, ends, last, minimum } = planning;
	let best: Partition | undefined;
	const visit = (cuts: number[], previous: number) => {
		if (cuts.length === bands - 1) {
			if (weightedRanks(planning, previous + 1, last) < minimum) return;
			const bounds = [...cuts, last];
			const lengths = bounds.map((end, band) =>
				bandLength(planning, band === 0 ? 0 : bounds[band - 1]! + 1, end),
			);
			const longest = Math.max(...lengths);
			if (Math.min(...lengths) < balance * longest) return;
			const squares = lengths.reduce((sum, length) => sum + length ** 2, 0);
			if (!best || longest < best.longest || (longest === best.longest && squares < best.squares))
				best = { ends: bounds, longest, squares };
			return;
		}
		for (const end of ends)
			if (
				end !== last &&
				end > previous &&
				weightedRanks(planning, previous + 1, end) >= minimum &&
				(previous < 0 || !spansCuts(planning, previous, end))
			)
				visit([...cuts, end], end);
	};
	visit([], -1);
	return best;
}

function shortestPartitions(planning: WrapPlanning, bands: number): Map<number, Partition> {
	const { ends, last, minimum } = planning;
	let partitions = new Map<number, Partition>();
	for (const end of ends)
		if (weightedRanks(planning, 0, end) >= minimum && end < last)
			partitions.set(end, {
				ends: [end],
				longest: bandLength(planning, 0, end),
				squares: bandLength(planning, 0, end) ** 2,
			});
	for (let band = 2; band <= bands; band += 1) {
		const next = new Map<number, Partition>();
		for (const end of ends) {
			if (band === bands ? end !== last : end === last) continue;
			for (const [previous, partition] of [...partitions].reverse()) {
				if (end <= previous || weightedRanks(planning, previous + 1, end) < minimum) continue;
				if (end !== last && spansCuts(planning, previous, end)) continue;
				const length = bandLength(planning, previous + 1, end);
				const candidate = {
					ends: [...partition.ends, end],
					longest: Math.max(partition.longest, length),
					squares: partition.squares + length ** 2,
				};
				const best = next.get(end);
				if (
					!best ||
					candidate.longest < best.longest ||
					(candidate.longest === best.longest && candidate.squares < best.squares)
				)
					next.set(end, candidate);
			}
		}
		partitions = next;
	}
	return partitions;
}

function chooseBands(
	planning: WrapPlanning,
): { aspect: number; ends: readonly number[] } | undefined {
	const { ends, zone } = planning;
	let chosen: { aspect: number; ends: readonly number[] } | undefined;
	const [fewest, most] = zone
		? [zone.bands, Math.min(zone.bands, ends.length)]
		: [2, Math.min(MAX_BANDS, ends.length)];
	for (let bands = fewest; bands <= most; bands += 1) {
		const partitions = shortestPartitions(planning, bands);
		const partition =
			planning.balance > 0 ? evenPartition(planning, bands) : partitions.get(planning.last);
		if (!partition) continue;
		const starts = [0, ...partition.ends.slice(0, -1).map((end) => end + 1)];
		const across =
			starts.reduce(
				(sum, start, band) => sum + breadth(planning, start, partition.ends[band]!),
				0,
			) +
			(bands - 1) * BAND_GAP;
		const aspect = exportAspect(partition.longest, across);
		if (!chosen || aspect < chosen.aspect) chosen = { aspect, ends: partition.ends };
		if (aspect <= WRAP_TARGET_ASPECT) break;
	}
	return chosen;
}

function wrapOfBands(planning: WrapPlanning, chosen: { ends: readonly number[] }): Wrap {
	const { continuationAfter, last, skippingAfter, zone } = planning;
	const bandOf = new Map<string, number>();
	let band = 0;
	for (const [index, metric] of planning.rankMetrics.entries()) {
		for (const shape of metric.shapes) bandOf.set(shape.nodeId, band);
		if (chosen.ends.includes(index) && index !== last) band += 1;
	}
	return {
		bandOf,
		continuations: new Set(
			chosen.ends.filter((end) => end !== last).map((end) => continuationAfter.get(end)!),
		),
		...(zone ? { under: true } : {}),
		...(chosen.ends.some((end) => skippingAfter.has(end)) ? { skips: true } : {}),
	};
}

/**
 * How many ranks of the whole flow each zone's block stands for: the ranks of
 * its own flow, a nested zone counting its own, and never fewer than two, since
 * a zone with its header reads as a block of its own rather than a stray step.
 */
function zoneFlowRanks(structure: GroupStructure): Map<string, number> {
	const levels = new Map(structure.groups.map((level) => [level.group.id, level]));
	const weights = new Map<string, number>();
	const weigh = (level: GroupLevel): number => {
		for (const child of level.children) weigh(levels.get(child)!);
		const ranks = [...level.flow.order.plain.values()].reduce(
			(sum, ids) => sum + Math.max(...ids.map((id) => weights.get(id) ?? 1)),
			0,
		);
		weights.set(groupUnitId(level.group.id), Math.max(2, ranks));
		return ranks;
	};
	for (const level of structure.groups) if (!structure.parentOf.has(level.group.id)) weigh(level);
	return weights;
}

/** Single-level zoned wrap plans laid out beside the first, since a plan may route worse. */
const ZONE_WRAP_ALTERNATIVES = 2;

export const ZONE_WRAP_ROUNDS = 2;

interface ZoneWrapPlanning {
	readonly layoutGraph: GraphLayout;
	readonly structure: GroupStructure;
	readonly arrangement: Arrangement;
	readonly balance: number;
	readonly hangZones: boolean;
	readonly row: boolean;
	readonly levels: ReadonlyMap<string, RankedFlow>;
	readonly weights: ReadonlyMap<string, number>;
	readonly growX: number;
	readonly growY: number;
}

type ZonePlan = {
	aspect: number;
	bands: number;
	next: Map<string, Wrap>;
	placed: PositionedLayout;
};

/**
 * Bands for a grouped flow too long for its breadth, best first. Each level
 * (the top level or one zone's members) wraps as a plain flow does, in the
 * stated direction, its groups whole ranks of it (planWrap). A flat group's
 * members never wrap: its frame stays one block of the top level, which alone
 * wraps, a row or column of groups laid out in rows or columns of them.
 * Levels wrap one at a time:
 * each time the level and band count that bring the whole diagram within
 * WRAP_TARGET_ASPECT with the fewest bands or, if none does, nearest it, while
 * that keeps helping. A row keeps its zones along the flow (see `hangZones`). The
 * single-level plans that come next are alternatives,
 * since a plan may route worse than the layout it replaces. Planning routes
 * nothing: it measures the unrouted layout, scaled by how far the routed one
 * (`drawn`) outgrows it, since routes widen zones for their stubs.
 */
export function planZoneWraps(
	layoutGraph: GraphLayout,
	structure: GroupStructure,
	arrangement: Arrangement,
	balance: number,
	drawn: { readonly width: number; readonly height: number },
	hangZones = false,
): ReadonlyMap<string, Wrap>[] {
	const diagram = layoutGraph.input;
	let wraps = new Map(arrangement.zoneWraps ?? []);
	const start = unroutedZoneLayout(layoutGraph, arrangement, wraps);
	// In a row, a cut before a zone hangs that zone under the steps or zone before
	// it, though the flow passes from one to the next along the row, so every
	// zone of a level stays in the level's first band and only steps past them
	// wrap, as a bucket hangs under the VPC beside it. With `hangZones`, a row
	// plans only the cuts that hang a zone, which a layout keeps only where they
	// cross fewer lines (layoutDiagram). Flat groups, such as teams, still wrap a
	// long row into rows of whole groups. A column's cut stands the later group
	// beside the earlier instead, across a wide export, where keeping both in one
	// column would wrap the group inside it into a taller one.
	const planning: ZoneWrapPlanning = {
		arrangement,
		balance,
		growX: drawn.width / start.bounds.width,
		growY: drawn.height / start.bounds.height,
		hangZones,
		layoutGraph,
		levels: new Map<string, RankedFlow>([
			[TOP_LEVEL, structure.top],
			...(structure.zoned
				? structure.groups.map((level) => [level.group.id, level.flow] as const)
				: []),
		]),
		row: diagram.layout.direction === "LR" || diagram.layout.direction === "RL",
		structure,
		weights: zoneFlowRanks(structure),
	};
	const planned = wraps.size;
	let current = predictZoneLayout(planning, wraps);
	const alternatives: Map<string, Wrap>[] = [];
	while (current.aspect > WRAP_TARGET_ASPECT) {
		const helping = levelPlans(planning, wraps, current)
			.filter((plan) => plan.aspect < current.aspect)
			.sort(rankZonePlans);
		const [chosen] = helping;
		if (!chosen) break;
		if (wraps.size === planned) alternatives.push(...alternativePlans(chosen, helping));
		wraps = chosen.next;
		current = chosen;
	}
	const result = wraps.size > planned ? [wraps, ...alternatives] : [];
	return planning.row && hangZones
		? result.filter((zoneWraps) => hangsAnyZone(planning, zoneWraps))
		: result;
}

function unroutedZoneLayout(
	layoutGraph: GraphLayout,
	arrangement: Arrangement,
	zoneWraps: ReadonlyMap<string, Wrap>,
) {
	const placed = positionLayout(layoutGraph, new Map(), new Map(), {
		...arrangement,
		zoneWraps,
	});
	return { bounds: boundsOf([...placed.nodes, ...groupBlocks(placed.groups)]), placed };
}

function predictZoneLayout(planning: ZoneWrapPlanning, zoneWraps: ReadonlyMap<string, Wrap>) {
	const { bounds, placed } = unroutedZoneLayout(
		planning.layoutGraph,
		planning.arrangement,
		zoneWraps,
	);
	return {
		aspect: exportAspect(bounds.width * planning.growX, bounds.height * planning.growY),
		placed,
	};
}

function rankZonePlans(left: ZonePlan, right: ZonePlan): number {
	const [inLeft, inRight] = [left, right].map((plan) => plan.aspect <= WRAP_TARGET_ASPECT);
	if (inLeft !== inRight) return inLeft ? -1 : 1;
	return inLeft
		? left.bands - right.bands || left.aspect - right.aspect
		: left.aspect - right.aspect;
}

function zonesOf(planning: ZoneWrapPlanning, level: string): Set<string> {
	const { structure } = planning;
	return new Set(
		structure.zoned
			? structure.groups.flatMap(({ group }) =>
					(structure.parentOf.get(group.id) ?? TOP_LEVEL) === level ? [groupUnitId(group.id)] : [],
				)
			: [],
	);
}

function hangsAnyZone(planning: ZoneWrapPlanning, zoneWraps: ReadonlyMap<string, Wrap>): boolean {
	return [...zoneWraps].some(([id, wrap]) =>
		[...zonesOf(planning, id)].some((unit) => (wrap.bandOf.get(unit) ?? 0) > 0),
	);
}

function skipping(zoneWraps: ReadonlyMap<string, Wrap>): boolean {
	return [...zoneWraps.values()].some((wrap) => wrap.skips);
}

function levelPlans(
	planning: ZoneWrapPlanning,
	wraps: ReadonlyMap<string, Wrap>,
	current: { readonly placed: PositionedLayout },
): ZonePlan[] {
	const { arrangement, layoutGraph, row, hangZones } = planning;
	const sizes = new Map<string, { width: number; height: number }>([
		...current.placed.nodes.map((node) => [node.nodeId, node] as const),
		...(current.placed.groups?.frames ?? []).map(
			(frame) => [groupUnitId(frame.id), frame.box] as const,
		),
	]);
	const plans: ZonePlan[] = [];
	for (const [id, level] of planning.levels) {
		if (wraps.has(id)) continue;
		// Cuts that carry a line skipping ranks may balance the bands better,
		// but the line may cross another, so the cuts that carry none are
		// planned too where they differ.
		const byBands = new Map<string, ZonePlan>();
		for (const skips of [true, false])
			for (let bands = 2; bands <= MAX_BANDS; bands += 1) {
				const wrap = planWrap(
					level,
					layoutGraph.input.layout,
					arrangement.reorder,
					planning.balance,
					{
						bands,
						sizes,
						weights: planning.weights,
						skips,
						...(row && !hangZones ? { firstBand: zonesOf(planning, id) } : {}),
					},
				);
				if (wrap.bandOf.size === 0) continue;
				const key = [...wrap.bandOf].join(" ");
				let plan = byBands.get(key);
				if (!plan) {
					const next = new Map([...wraps, [id, wrap]]);
					plan = { ...predictZoneLayout(planning, next), bands, next };
					byBands.set(key, plan);
					plans.push(plan);
				}
				if (plan.aspect <= WRAP_TARGET_ASPECT) break;
			}
	}
	return plans;
}

// A plan whose cuts carry a skipping line gives way to one without that
// routes better (layoutDiagram), so one such plan always comes along.
function alternativePlans(chosen: ZonePlan, helping: readonly ZonePlan[]): Map<string, Wrap>[] {
	const next = helping.slice(1, 1 + ZONE_WRAP_ALTERNATIVES);
	const plain =
		skipping(chosen.next) && next.every((plan) => skipping(plan.next))
			? helping.find((plan) => !skipping(plan.next))
			: undefined;
	return [...next, ...(plain ? [plain] : [])].map((plan) => plan.next);
}
