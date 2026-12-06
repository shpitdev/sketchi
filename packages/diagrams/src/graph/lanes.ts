/** Owns lane positions: lane columns, lane geometry and the lane wrap plan. */
import { Graph } from "effect";
import { type GraphInput, type GraphEdge } from "./input";
import {
	type CanvasShapeElement as NodeSceneElement,
	AXIS_ALIGNED_EPSILON,
} from "@sketchi/drawing";
import { branches, branchLabelMetrics, PADDING, MAX_DIAMOND_LABEL_LINE_UNITS } from "./measure";
import {
	HORIZONTAL_GAP,
	PORT_SPACING,
	portKey,
	FORWARD_SIDE,
	ROUTE_STUB_LENGTH,
	OPPOSITE_EDGE,
} from "./geometry";
import {
	incomingEdges,
	flowEdges,
	type GraphLayout,
	nodeOrderMap,
	RANK_SWEEP_COUNT,
} from "./topology";
import {
	type ConnectionEdge,
	type Wrap,
	type Arrangement,
	type PositionedLayout,
	type Box,
	type LaneFrame,
} from "./layout-types";
import { exportAspect } from "./readability";
import { boundsOf, measureLaneLabel, LANE_HEADER_PADDING, laneElementBases } from "./containers";
import {
	BAND_GAP,
	MAX_BANDS,
	NO_WRAP,
	PLAIN_ARRANGEMENT,
	sizedShapes,
	WRAP_TARGET_ASPECT,
} from "./arrangement";

/** Inner padding of a lane across the flow, around its steps. */
const LANE_PADDING = 32;

/** Room along the flow before a lane's first steps and after its last. */
const LANE_END_PADDING = 48;

/**
 * Columns of lanes sit at least two stubs apart, closer than ranks: the stubs
 * and labels between two columns widen the gap as they need.
 */
const LANE_COLUMN_GAP = 2 * ROUTE_STUB_LENGTH;

/** A step in a row of lanes is at least this wide, narrower than elsewhere. */
const LANE_MIN_NODE_WIDTH = 144;

/** Room a lane keeps between its boundary and where its steps' lines turn. */
const LANE_ROOM = 2 * PORT_SPACING;

/** A vertical lane's header is at least this tall. */
const LANE_HEADER_MIN_HEIGHT = 44;

/**
 * A row of lanes still longer than this for its breadth once tightened, as the
 * PNG frames it, raises its thinnest lanes: past 2.5 a reader takes it for an
 * extreme strip.
 */
export const LANE_ASPECT = 2.4;

/** Whether a diagram declares lanes; a laned diagram puts every node in one. */
export function laned(diagram: GraphInput): boolean {
	return (diagram.lanes ?? []).length > 0;
}

/**
 * The column along the flow each step of a laned diagram takes. A step comes
 * after every step before it in its own lane and every step that leads to it
 * from a lane further than the next one. A step reached from the neighboring
 * lane may share that step's column, so the handoff runs straight across the
 * boundary between them; a source hands off straight to one step per lane.
 *
 * With `through`, a handoff to a lane further away may share its source's
 * column too, running straight across the lanes between, where none of their
 * steps stands in that column.
 */
export function laneColumns(layoutGraph: GraphLayout, through = false): Map<string, number> {
	const diagram = layoutGraph.input;
	const lanes = diagram.lanes ?? [];
	const laneIndex = new Map(lanes.map((lane, index) => [lane.id, index]));
	const laneOf = new Map(
		diagram.nodes.map((node) => [node.id, laneIndex.get(node.lane ?? "") ?? 0]),
	);
	const feedback = layoutGraph.feedback;
	const forward = diagram.edges.filter(
		(edge) => !feedback.has(edge.id) && edge.source !== edge.target,
	);
	// A source's first forward edge into each neighboring lane may stay in its
	// column, and with `through` into each lane further away.
	const straight = new Set<string>();
	const far = new Set<string>();
	const handedOff = new Set<string>();
	for (const edge of forward) {
		const [from, to] = [laneOf.get(edge.source)!, laneOf.get(edge.target)!];
		const key = `${edge.source}\u0000${to}`;
		const skips = Math.abs(from - to) > 1;
		if (from === to || (skips && !through) || handedOff.has(key)) continue;
		handedOff.add(key);
		(skips ? far : straight).add(edge.id);
	}
	// Each column depends only on its predecessors. Native topological order
	// therefore preserves the result without another ready queue or edge buckets.
	const forwardGraph = Graph.mutate(layoutGraph.flow.graph, (mutable) => {
		Graph.filterEdges(mutable, (edge) => !feedback.has(edge.id) && edge.source !== edge.target);
	});
	const place = (stay: ReadonlySet<string>) => {
		const column = new Map<string, number>();
		const reached = new Map<string, number[]>();
		for (const id of Graph.values(Graph.topo(forwardGraph))) {
			const lane = laneOf.get(id)!;
			const incoming = incomingEdges(layoutGraph.flow, id).filter(
				(edge) => !feedback.has(edge.id) && edge.source !== edge.target,
			);
			const before = lanes.map((_, index) =>
				Math.max(-1, ...incoming.map((edge) => reached.get(edge.source)![index]!)),
			);
			let at = before[lane]! + 1;
			for (const edge of incoming)
				at = Math.max(at, column.get(edge.source)! + (stay.has(edge.id) ? 0 : 1));
			column.set(id, at);
			before[lane] = at;
			reached.set(id, before);
		}
		return column;
	};
	// A far handoff that a step of a lane between would stand in the way of
	// moves on a column after all, until none does.
	const edges = new Map(forward.map((edge) => [edge.id, edge]));
	for (;;) {
		const column = place(new Set([...straight, ...far]));
		const blocked = [...far].filter((id) => {
			const { source, target } = edges.get(id)!;
			const at = column.get(source)!;
			if (column.get(target) !== at) return false;
			const [low, high] = [laneOf.get(source)!, laneOf.get(target)!].sort((a, b) => a - b);
			return diagram.nodes.some((node) => {
				const lane = laneOf.get(node.id)!;
				return lane > low! && lane < high! && column.get(node.id) === at;
			});
		});
		if (blocked.length === 0) return column;
		for (const id of blocked) far.delete(id);
	}
}

/**
 * A laned diagram's steps and lanes before they are placed: each step's column
 * and offset across its lane's content, each column's depth and the gap after
 * it, and each lane's breadth, padding and header. Steps that share a lane and
 * a column stack across the lane in the order that keeps their edges least
 * crossed. Lanes take the breadth their busiest column needs, at least
 * `minimumBreadth`, and columns hold their stubs and labels as ranks do.
 */
function laneGeometry(
	layoutGraph: GraphLayout,
	minimumSizes: ReadonlyMap<string, { width: number; height: number }>,
	stubReach: ReadonlyMap<string, number>,
	through = false,
	minimumBreadth = 0,
) {
	const diagram = layoutGraph.input;
	const lanes = diagram.lanes!;
	const { direction } = diagram.layout;
	const vertical = direction === "TB" || direction === "BT";
	const [along, across] = vertical ? (["y", "x"] as const) : (["x", "y"] as const);
	const [depthOf, breadthOf] = vertical
		? (["height", "width"] as const)
		: (["width", "height"] as const);
	const [lowSide, highSide]: readonly [ConnectionEdge, ConnectionEdge] = vertical
		? ["left", "right"]
		: ["top", "bottom"];
	const forwardSide = FORWARD_SIDE[direction];
	const backSide = OPPOSITE_EDGE[forwardSide];
	const reachOf = (nodeId: string, side: ConnectionEdge) =>
		stubReach.get(portKey(nodeId, side)) ?? 0;
	// Rows of lanes run long, so their steps wrap sooner and keep only the width
	// their labels need.
	const shapes = vertical
		? sizedShapes(layoutGraph.flow, minimumSizes, vertical)
		: sizedShapes(
				layoutGraph.flow,
				minimumSizes,
				vertical,
				LANE_MIN_NODE_WIDTH,
				MAX_DIAMOND_LABEL_LINE_UNITS,
			);
	const columns = laneColumns(layoutGraph, through);
	const laneIndex = new Map(lanes.map((lane, index) => [lane.id, index]));
	const laneOf = new Map(diagram.nodes.map((node) => [node.id, node.lane!]));
	const columnCount = Math.max(0, ...columns.values()) + 1;

	// Cells of one lane and one column, stacked across in barycentric order.
	const cells = lanes.map(() => Array.from({ length: columnCount }, () => [] as string[]));
	for (const node of diagram.nodes)
		cells[laneIndex.get(node.lane!)!]![columns.get(node.id)!]!.push(node.id);
	const feedback = layoutGraph.feedback;
	const neighbors = new Map(diagram.nodes.map((node) => [node.id, [] as string[]]));
	for (const edge of diagram.edges) {
		if (feedback.has(edge.id) || edge.source === edge.target) continue;
		neighbors.get(edge.source)!.push(edge.target);
		neighbors.get(edge.target)!.push(edge.source);
	}
	const nodeOrder = nodeOrderMap(diagram.nodes);
	const key = (id: string) => {
		const cell = cells[laneIndex.get(laneOf.get(id)!)!]![columns.get(id)!]!;
		return laneIndex.get(laneOf.get(id)!)! + (cell.indexOf(id) + 0.5) / cell.length;
	};
	for (let sweep = 0; sweep < RANK_SWEEP_COUNT; sweep += 1)
		for (const lane of cells)
			for (const cell of lane) {
				if (cell.length < 2) continue;
				const score = new Map(
					cell.map((id) => {
						const around = neighbors.get(id)!;
						return [
							id,
							around.length > 0
								? around.reduce((sum, other) => sum + key(other), 0) / around.length
								: key(id),
						];
					}),
				);
				cell.sort((a, b) => score.get(a)! - score.get(b)! || nodeOrder.get(a)! - nodeOrder.get(b)!);
			}

	// Along the flow: each column's depth and the gap after it, as between ranks.
	const columnOf = Array.from({ length: columnCount }, (_, index) =>
		diagram.nodes
			.filter((node) => columns.get(node.id) === index)
			.map((node) => shapes.get(node.id)!),
	);
	const depth = columnOf.map((column) => Math.max(0, ...column.map((shape) => shape[depthOf])));
	const reach = (column: readonly NodeSceneElement[], side: ConnectionEdge) =>
		Math.max(0, ...column.map((shape) => reachOf(shape.nodeId, side)));
	const gapAfter = columnOf.map((column, index) => {
		const ids = new Set(column.map((shape) => shape.nodeId));
		// A label on a line that leaves for a later column lengthens its stub.
		const labelGap = vertical
			? 0
			: Math.max(
					0,
					...flowEdges(layoutGraph.flow)
						.filter(
							(edge) =>
								ids.has(edge.source) && edge.label && (columns.get(edge.target) ?? 0) > index,
						)
						.map(
							(edge) =>
								branchLabelMetrics(edge, branches(shapes.get(edge.source)?.kind)).width +
								16 +
								ROUTE_STUB_LENGTH * 2,
						),
				);
		const next = columnOf[index + 1];
		const stubGap =
			next && stubReach.size > 0
				? reach(column, forwardSide) + reach(next, backSide) + PORT_SPACING
				: 0;
		return Math.max(LANE_COLUMN_GAP, labelGap, stubGap);
	});
	// Across the flow: each lane's stacked content, centered cell by cell.
	const gapBetween = (low: string, high: string) =>
		Math.max(HORIZONTAL_GAP, reachOf(low, highSide) + reachOf(high, lowSide) + PORT_SPACING);
	const stackBreadth = (cell: readonly string[]) =>
		cell.reduce(
			(sum, id, index) =>
				sum + shapes.get(id)![breadthOf] + (index > 0 ? gapBetween(cell[index - 1]!, id) : 0),
			0,
		);
	const content = cells.map((lane) => Math.max(0, ...lane.map(stackBreadth)));
	// Local offsets across each lane's content.
	const offset = new Map<string, number>();
	for (const [lane, laneCells] of cells.entries())
		for (const cell of laneCells) {
			let at = (content[lane]! - stackBreadth(cell)) / 2;
			for (const [index, id] of cell.entries()) {
				if (index > 0) at += gapBetween(cell[index - 1]!, id);
				offset.set(id, at);
				at += shapes.get(id)![breadthOf];
			}
		}
	// A lane's padding holds its steps' stubs on the sides that face its edges, with a lane to spare.
	const padding = cells.map((laneCells, lane) => {
		const ids = laneCells.flat();
		const pad = (side: ConnectionEdge) =>
			Math.max(
				LANE_PADDING,
				...ids.map((id) => {
					const inset =
						side === lowSide
							? offset.get(id)!
							: content[lane]! - offset.get(id)! - shapes.get(id)![breadthOf];
					return reachOf(id, side) - inset + LANE_ROOM;
				}),
			);
		return { low: pad(lowSide), high: pad(highSide) };
	});

	// Headers: a row's header is as wide as the widest name; a column's as tall as the tallest.
	const names = lanes.map((lane) => measureLaneLabel(lane.label));
	const headerDepth = vertical
		? 0
		: Math.max(...names.map((name) => name.textWidth)) + 2 * LANE_HEADER_PADDING;
	const breadth = cells.map((_, lane) =>
		Math.max(
			minimumBreadth,
			padding[lane]!.low + content[lane]! + padding[lane]!.high,
			vertical
				? measureLaneLabel(lanes[lane]!.label).longestWord + 2 * LANE_HEADER_PADDING
				: names[lane]!.textHeight + 2 * LANE_HEADER_PADDING,
		),
	);
	const wrapped = lanes.map((lane, index) =>
		vertical
			? measureLaneLabel(lane.label, breadth[index]! - 2 * LANE_HEADER_PADDING)
			: names[index]!,
	);
	const headerSize = vertical
		? Math.max(
				LANE_HEADER_MIN_HEIGHT,
				...wrapped.map((name) => name.textHeight + 2 * LANE_HEADER_PADDING),
			)
		: Math.ceil(headerDepth);

	const poolBreadth = breadth.reduce((sum, laneBreadth) => sum + laneBreadth, 0);
	return {
		along,
		across,
		backSide,
		breadth,
		columnCount,
		columnOf,
		columns,
		content,
		depth,
		depthOf,
		forwardSide,
		gapAfter,
		headerSize,
		laneIndex,
		laneOf,
		offset,
		padding,
		poolBreadth,
		reach,
		shapes,
		vertical,
		wrapped,
	};
}

/** Forward edges a pool cut may carry from one pool to the next. */
const MAX_LANE_CONTINUATIONS = 2;

/**
 * Pools for a laned flow too long for its breadth: runs of whole columns, each
 * drawn as a full set of lanes, stacked across the flow. A cut falls between
 * two columns that no loop spans and at most two forward edges cross, which
 * then continue from one pool into the next. Pools stay at least two columns
 * long and as even as the cuts allow, and the fewest pools that bring the
 * drawing within the target aspect win.
 */
export function planLaneWrap(layoutGraph: GraphLayout): Wrap {
	const diagram = layoutGraph.input;
	const { columnCount, columns, depth, gapAfter, headerSize, poolBreadth } = laneGeometry(
		layoutGraph,
		new Map(),
		new Map(),
	);
	if (columnCount < 2 * 2) return NO_WRAP;
	const feedback = layoutGraph.feedback;
	const span = (edge: GraphEdge) => {
		const [from, to] = [columns.get(edge.source)!, columns.get(edge.target)!];
		return [Math.min(from, to), Math.max(from, to)] as const;
	};
	// Forward edges crossing the cut after each column, or undefined where a loop spans it.
	const crossing = Array.from({ length: columnCount - 1 }, (_, cut) => {
		const spanning = diagram.edges.filter((edge) => {
			const [low, high] = span(edge);
			return low <= cut && high > cut;
		});
		return spanning.some((edge) => feedback.has(edge.id)) ||
			spanning.length > MAX_LANE_CONTINUATIONS
			? undefined
			: spanning.map((edge) => edge.id);
	});
	const length = (from: number, to: number) =>
		headerSize +
		2 * LANE_END_PADDING +
		depth.slice(from, to + 1).reduce((sum, value) => sum + value, 0) +
		gapAfter.slice(from, to).reduce((sum, value) => sum + value, 0);
	const last = columnCount - 1;
	const natural = exportAspect(length(0, last), poolBreadth);
	type Partition = { cuts: number[]; longest: number; carried: number; squares: number };
	const better = (a: Partition, b: Partition | undefined) =>
		!b ||
		a.longest < b.longest - AXIS_ALIGNED_EPSILON ||
		(Math.abs(a.longest - b.longest) <= AXIS_ALIGNED_EPSILON &&
			(a.carried < b.carried || (a.carried === b.carried && a.squares < b.squares)));
	let chosen: { aspect: number; cuts: readonly number[] } | undefined;
	for (let pools = 2; pools <= MAX_BANDS; pools += 1) {
		// Best partitions of the columns up to each end into a number of pools.
		let partitions = new Map<number, Partition>();
		for (let end = 1; end < last; end += 1)
			if (crossing[end] !== undefined)
				partitions.set(end, {
					cuts: [end],
					longest: length(0, end),
					carried: crossing[end]!.length,
					squares: length(0, end) ** 2,
				});
		for (let pool = 2; pool < pools; pool += 1) {
			const next = new Map<number, Partition>();
			for (const [previous, partition] of partitions)
				for (let end = previous + 2; end < last; end += 1) {
					if (crossing[end] === undefined) continue;
					const size = length(previous + 1, end);
					const candidate = {
						cuts: [...partition.cuts, end],
						longest: Math.max(partition.longest, size),
						carried: partition.carried + crossing[end]!.length,
						squares: partition.squares + size ** 2,
					};
					if (better(candidate, next.get(end))) next.set(end, candidate);
				}
			partitions = next;
		}
		let best: Partition | undefined;
		for (const [previous, partition] of partitions) {
			if (last < previous + 2) continue;
			const size = length(previous + 1, last);
			const candidate = {
				...partition,
				longest: Math.max(partition.longest, size),
				squares: partition.squares + size ** 2,
			};
			if (better(candidate, best)) best = candidate;
		}
		if (!best) continue;
		const across = pools * poolBreadth + (pools - 1) * lanePoolGap(MAX_LANE_CONTINUATIONS);
		const aspect = exportAspect(best.longest, across);
		if (!chosen || aspect < chosen.aspect) chosen = { aspect, cuts: best.cuts };
		if (aspect <= WRAP_TARGET_ASPECT) break;
	}
	if (!chosen || chosen.aspect >= natural) return NO_WRAP;
	const poolOf = (column: number) => chosen.cuts.filter((cut) => cut < column).length;
	return {
		bandOf: new Map(diagram.nodes.map((node) => [node.id, poolOf(columns.get(node.id)!)])),
		continuations: new Set(chosen.cuts.flatMap((cut) => crossing[cut]!)),
	};
}

/** The room between two pools of a wrapped laned diagram, for the continuations between them. */
function lanePoolGap(continuations: number): number {
	return Math.max(BAND_GAP, 2 * ROUTE_STUB_LENGTH + (continuations + 1) * PORT_SPACING);
}

/**
 * Lay a laned diagram out: each step in its lane's band at its column. A
 * wrapped one cuts its columns into pools, each a full set of lanes with their
 * headers, stacked across the flow; every pool runs one length. RL and BT read
 * their columns backward; headers stay on the left or top.
 */
export function positionLanedNodes(
	layoutGraph: GraphLayout,
	minimumSizes: ReadonlyMap<string, { width: number; height: number }>,
	stubReach: ReadonlyMap<string, number>,
	arrangement: Arrangement = PLAIN_ARRANGEMENT,
): PositionedLayout {
	const diagram = layoutGraph.input;
	const { compactGaps, wrap } = arrangement;
	const lanes = diagram.lanes!;
	const { direction } = diagram.layout;
	const {
		along,
		across,
		backSide,
		breadth,
		columnCount,
		columnOf,
		columns,
		content,
		depth,
		depthOf,
		forwardSide,
		gapAfter,
		headerSize,
		laneIndex,
		laneOf,
		offset,
		padding,
		poolBreadth,
		reach,
		shapes,
		vertical,
		wrapped,
	} = laneGeometry(
		layoutGraph,
		minimumSizes,
		stubReach,
		arrangement.throughHandoffs,
		arrangement.laneBreadth,
	);
	// Each column's pool; a wrap cuts between whole columns.
	const poolOf = columnOf.map((column) => wrap.bandOf.get(column[0]?.nodeId ?? "") ?? 0);
	const poolCount = Math.max(0, ...poolOf) + 1;
	const firstOf = (pool: number) => poolOf.indexOf(pool);
	const lastOf = (pool: number) => poolOf.lastIndexOf(pool);
	const pools = Array.from({ length: poolCount }, (_, pool) => pool);
	// Room before each pool's first column and after its last; reading backward,
	// the last column sits next to the header.
	const before = Math.max(
		LANE_END_PADDING,
		...pools.map((pool) => reach(columnOf[firstOf(pool)] ?? [], backSide) + LANE_ROOM),
	);
	const after = Math.max(
		LANE_END_PADDING,
		...pools.map((pool) => reach(columnOf[lastOf(pool)] ?? [], forwardSide) + LANE_ROOM),
	);
	const backward = direction === "RL" || direction === "BT";
	const [leading, trailing] = backward ? [after, before] : [before, after];
	const poolAlong = PADDING;
	const bodyStart = poolAlong + headerSize + leading;
	const columnStart: number[] = [];
	let cursor = bodyStart;
	let bodyLength = 0;
	for (const [index, columnDepth] of depth.entries()) {
		if (index > 0 && poolOf[index] !== poolOf[index - 1]) cursor = bodyStart;
		columnStart.push(cursor);
		cursor += columnDepth;
		bodyLength = Math.max(bodyLength, cursor - bodyStart);
		if (index < columnCount - 1 && poolOf[index + 1] === poolOf[index])
			cursor += Math.min(compactGaps?.get(index) ?? Infinity, gapAfter[index]!);
	}
	const bodyEnd = bodyStart + bodyLength;
	const poolEnd = bodyEnd + trailing;
	// Pools stack across the flow, each gap holding the continuations that cross it.
	const crossing = pools.map((pool) =>
		[...wrap.continuations].filter((id) => {
			const edge = diagram.edges.find((candidate) => candidate.id === id);
			return edge !== undefined && wrap.bandOf.get(edge.source) === pool;
		}),
	);
	const poolStart: number[] = [];
	cursor = PADDING;
	for (const pool of pools) {
		poolStart.push(cursor);
		cursor += poolBreadth + lanePoolGap(crossing[pool]!.length);
	}
	const laneStart = (pool: number, lane: number) =>
		poolStart[pool]! + breadth.slice(0, lane).reduce((sum, laneBreadth) => sum + laneBreadth, 0);
	const nodes = diagram.nodes.map((node) => {
		const shape = shapes.get(node.id)!;
		const lane = laneIndex.get(node.lane!)!;
		const column = columns.get(node.id)!;
		const forwardAlong = columnStart[column]! + (depth[column]! - shape[depthOf]) / 2;
		const alongAt = backward ? bodyStart + bodyEnd - forwardAlong - shape[depthOf] : forwardAlong;
		const acrossAt =
			laneStart(poolOf[column]!, lane) +
			padding[lane]!.low +
			(breadth[lane]! - padding[lane]!.low - padding[lane]!.high - content[lane]!) / 2 +
			offset.get(node.id)!;
		const placed: NodeSceneElement = { ...shape, [along]: alongAt, [across]: acrossAt };
		return placed;
	});
	const box = (alongFrom: number, alongSize: number, acrossFrom: number, acrossSize: number): Box =>
		vertical
			? { x: acrossFrom, y: alongFrom, width: acrossSize, height: alongSize }
			: { x: alongFrom, y: acrossFrom, width: alongSize, height: acrossSize };
	const bases = laneElementBases(lanes, poolCount, new Set(diagram.nodes.map((node) => node.id)));
	const frames = pools.flatMap((pool) =>
		lanes.map((lane, index): LaneFrame => ({
			box: box(poolAlong, poolEnd - poolAlong, laneStart(pool, index), breadth[index]!),
			elementId: pool === 0 ? bases.get(lane.id)! : `${bases.get(lane.id)!}:${pool + 1}`,
			header: box(poolAlong, headerSize, laneStart(pool, index), breadth[index]!),
			id: lane.id,
			label: lane.label,
			pool,
			text: wrapped[index]!.text,
		})),
	);
	const poolBoxes = pools.map((pool) =>
		box(poolAlong, poolEnd - poolAlong, poolStart[pool]!, poolBreadth),
	);
	return {
		lanes: {
			continuations: wrap.continuations,
			frames,
			laneOf,
			pool: boundsOf(poolBoxes),
			pools: poolBoxes,
			vertical,
		},
		nodes,
	};
}
