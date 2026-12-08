import {
	type DiagramLayout,
	type ConnectionEdge,
	type RoutedEdge,
	type RoutingPolish,
	type RouteOptions,
} from "../layout-types";
import { routeLength, routeBendCount } from "../route-geometry";
import {
	OPPOSITE_EDGE,
	isSelfLoop,
	center,
	EDGE_NORMAL,
	connectionKey,
	pointOnEdge,
	PORT_SPACING,
} from "../port-geometry";
import { type CanvasPoint as ScenePoint, AXIS_ALIGNED_EPSILON } from "@sketchi/drawing";
import { branches } from "../measure";
import { type GraphLayout } from "../topology";
import { portOffsetsAt, portJogCount } from "../layout-attempt";
import { routeAllEdges, sideEnds, turnsCorner } from "../route-search";
import { arrowCrossings } from "../layout-defects";
import { type GraphRenderOptions } from "../graph-options";
import { drawsNoWorse, lowerScore, nearOutlines } from "./polish-scores";
import { crossingPairs, CROSSING_REPAIR_MAX_EDGES } from "./crossing-repair";

interface ArrivalNesting {
	readonly feedback: ReadonlySet<string>;
	readonly polish: RoutingPolish;
	readonly routeOptions: RouteOptions;
	readonly finished: (layout: DiagramLayout) => DiagramLayout;
	readonly defectsOf: (layout: DiagramLayout) => readonly [number, number];
	readonly fewer: (a: readonly [number, number], b: readonly [number, number]) => boolean;
}

/**
 * The drawn layout with the forward lines that merge into one target nested.
 * Where such a line crosses another line into its target, or enters by the
 * side opposite one that faces its source and so winds round the target, it
 * moves into a side that faces its source and departs no line, alone or
 * trading sides with the merging lines already there. The target's merging
 * lines route again, with the lines whose ports shift, around the others as
 * they lie: the moved line first or last, and, where they share its side, in
 * either order along it. Which line runs inside depends on what stands beside
 * the corridor they share, so every order is tried. Of those that cross fewer
 * lines, or as few with fewer far sides and shorter merging lines, the one
 * with the fewest crossings, then far sides, then lines turning over a
 * corner, then the shortest merging lines is kept, where it turns no more
 * lines over a corner unless it crosses fewer, draws no worse, passes no
 * nearer a node and steps no more lines sideways beside a port. A family that places its own boxes keeps its lines, as does a
 * graph too large for the crossing repair.
 */
export function nestSharedArrivals(
	layoutGraph: GraphLayout,
	renderOptions: GraphRenderOptions,
	layout: DiagramLayout,
	finished: (layout: DiagramLayout) => DiagramLayout,
	defectsOf: (layout: DiagramLayout) => readonly [number, number],
	fewer: (a: readonly [number, number], b: readonly [number, number]) => boolean,
): DiagramLayout {
	const diagram = layoutGraph.input;

	const { lanes, polish, routeOptions } = layout;
	if (
		!polish?.sides ||
		!layout.portOffsets ||
		!routeOptions ||
		lanes ||
		renderOptions.placement ||
		diagram.edges.length > CROSSING_REPAIR_MAX_EDGES
	)
		return layout;
	const nesting: ArrivalNesting = {
		defectsOf,
		feedback: layoutGraph.feedback,
		fewer,
		finished,
		polish,
		routeOptions,
	};
	let current = layout;
	const targets = new Set(
		layout.routedEdges
			.filter((route) => merging(nesting, route))
			.map((route) => route.target.nodeId),
	);
	for (const targetId of targets) current = nestedAt(nesting, current, targetId);
	return current;
}

function merging({ feedback }: ArrivalNesting, route: RoutedEdge): boolean {
	return (
		!feedback.has(route.edge.id) &&
		!isSelfLoop(route) &&
		route.pinned === undefined &&
		route.pair === undefined
	);
}

// How far the route's source's middle lies out past a side of its target:
// positive where the side faces the source.
function beyond(route: RoutedEdge, side: ConnectionEdge): number {
	const [from, to, normal] = [center(route.source), center(route.target), EDGE_NORMAL[side]];
	const half = normal.x !== 0 ? route.target.width / 2 : route.target.height / 2;
	return (from.x - to.x) * normal.x + (from.y - to.y) * normal.y - half;
}

function facesAway(route: RoutedEdge): boolean {
	return beyond(route, OPPOSITE_EDGE[route.targetEdge]) > 0;
}

function cornered({ edgeArrows, routedEdges }: DiagramLayout): number {
	const ends = sideEnds(routedEdges);
	return edgeArrows.filter((arrow, index) => turnsCorner(routedEdges[index]!, arrow, ends)).length;
}

function nestingScore(members: ReadonlySet<number>, settled: DiagramLayout): number[] {
	return [
		arrowCrossings(settled.edgeArrows),
		[...members].filter((index) => facesAway(settled.routedEdges[index]!)).length,
		cornered(settled),
		[...members].reduce((sum, index) => sum + routeLength(settled.edgeArrows[index]!.points), 0),
	];
}

function improvesNesting(
	[crossings, far, , length]: readonly number[],
	[candidateCrossings, candidateFar, , candidateLength]: readonly number[],
): boolean {
	return (
		candidateCrossings! < crossings! ||
		(candidateCrossings === crossings &&
			candidateFar! < far! &&
			candidateLength! < length! - AXIS_ALIGNED_EPSILON)
	);
}

function nestedAt(
	nesting: ArrivalNesting,
	current: DiagramLayout,
	targetId: string,
): DiagramLayout {
	const members = new Set(
		current.routedEdges.flatMap((route, index) =>
			route.target.nodeId === targetId && merging(nesting, route) ? [index] : [],
		),
	);
	if (members.size < 2) return current;
	const crossed = new Set(
		crossingPairs(current.edgeArrows).flatMap(({ first, second }) =>
			members.has(first) && members.has(second) ? [first, second] : [],
		),
	);
	const misplaced = [...members].filter(
		(index) => crossed.has(index) || facesAway(current.routedEdges[index]!),
	);
	if (misplaced.length === 0) return current;
	const moves = nestingMoves(current, members, misplaced);
	return keptNesting(nesting, current, members, moves)?.layout ?? current;
}

function nestingMoves(
	current: DiagramLayout,
	members: ReadonlySet<number>,
	misplaced: readonly number[],
): Map<number, ConnectionEdge>[] {
	const sides: readonly ConnectionEdge[] = ["top", "right", "bottom", "left"];
	const target = current.routedEdges[misplaced[0]!]!.target;
	const departed = new Set(
		current.routedEdges.flatMap((route) => (route.source === target ? [route.sourceEdge] : [])),
	);
	const open = (index: number, side: ConnectionEdge) =>
		!departed.has(side) && beyond(current.routedEdges[index]!, side) > 0;
	return misplaced.flatMap((index) =>
		sides.flatMap((side) => {
			if (!open(index, side)) return [];
			const alone = new Map([[index, side]]);
			const from = current.routedEdges[index]!.targetEdge;
			const there = [...members].filter(
				(at) => at !== index && current.routedEdges[at]!.targetEdge === side,
			);
			return there.length > 0 && there.every((at) => open(at, from))
				? [alone, new Map([...alone, ...there.map((at) => [at, from] as const)])]
				: [alone];
		}),
	);
}

function keptNesting(
	nesting: ArrivalNesting,
	current: DiagramLayout,
	members: ReadonlySet<number>,
	moves: readonly Map<number, ConnectionEdge>[],
): { layout: DiagramLayout; score: number[] } | undefined {
	const { defectsOf, fewer, finished, polish, routeOptions } = nesting;
	const baseline = nestingScore(members, current);
	const [crossings, , corners] = baseline;
	let kept: { layout: DiagramLayout; score: number[] } | undefined;
	for (const move of moves) {
		const routes = current.routedEdges.map((route, at) =>
			move.has(at) ? { ...route, targetEdge: move.get(at)! } : route,
		);
		const offsets = portOffsetsAt(routes, polish, current.byApproach ?? false, false);
		const [index] = move.keys();
		const side = move.get(index!)!;
		const beside = [...members]
			.filter((at) => routes[at]!.targetEdge === side)
			.map((at) => connectionKey({ edgeId: routes[at]!.edge.id, endpoint: "target" }))
			.sort((a, b) => offsets.get(a)! - offsets.get(b)!);
		const reversed = new Map(offsets);
		for (const [at, key] of beside.entries())
			reversed.set(key, offsets.get(beside[beside.length - 1 - at]!)!);
		const others = [...members].filter((at) => at !== index);
		for (const ports of beside.length > 1 ? [offsets, reversed] : [offsets]) {
			const again = new Set(
				routes.flatMap((route, at) =>
					members.has(at) ||
					(["source", "target"] as const).some((endpoint) => {
						const key = connectionKey({ edgeId: route.edge.id, endpoint });
						return ports.get(key) !== current.portOffsets!.get(key);
					})
						? [at]
						: [],
				),
			);
			const indices = routes.map((_, at) => at);
			for (const merge of [
				[index!, ...others],
				[...others, index!],
			]) {
				const order = [
					...indices.filter((at) => !again.has(at)),
					...merge,
					...indices.filter((at) => again.has(at) && !members.has(at)),
				];
				const drafted = {
					...current,
					edgeArrows: routeAllEdges(
						routes,
						"orthogonal",
						ports,
						current.nodeShapes,
						{ ...routeOptions, midway: true },
						order,
						new Map(
							current.edgeArrows
								.filter((_, at) => !again.has(at))
								.map((arrow) => [arrow.edgeId, arrow]),
						),
					),
					portOffsets: ports,
					routedEdges: routes,
				};
				if (!improvesNesting(baseline, nestingScore(members, drafted))) continue;
				const candidate = finished(drafted);
				const candidateScore = nestingScore(members, candidate);
				if (
					improvesNesting(baseline, candidateScore) &&
					(candidateScore[2]! <= corners! || candidateScore[0]! < crossings!) &&
					(!kept || lowerScore(candidateScore, kept.score)) &&
					drawsNoWorse(candidate, current, defectsOf, fewer) &&
					nearOutlines(candidate) <= nearOutlines(current) &&
					portJogCount(candidate) <= portJogCount(current)
				)
					kept = { layout: candidate, score: candidateScore };
			}
		}
	}
	return kept;
}

/**
 * The drawn layout with each return into a decision that lands farther from
 * its source than a vertex no other line uses moved into the nearest such
 * vertex, leaving its source as it does or by a side that faces the vertex: a
 * return that winds round to the decision's far side, or shares a vertex with
 * a branch, reads as a detour into the wrong face. One line at a time routes
 * again, with the lines whose ports shift, around the others as they lie. Of
 * the sides tried, the shortest line is kept that bends no more and is
 * shorter than before, where the layout crosses no more lines, draws no worse
 * and passes no nearer a node. A family that places its own boxes keeps its
 * lines.
 */
export function returnsToNearVertices(
	layoutGraph: GraphLayout,
	renderOptions: GraphRenderOptions,
	layout: DiagramLayout,
	finished: (layout: DiagramLayout) => DiagramLayout,
	defectsOf: (layout: DiagramLayout) => readonly [number, number],
	fewer: (a: readonly [number, number], b: readonly [number, number]) => boolean,
): DiagramLayout {
	const { lanes, polish, routeOptions } = layout;
	if (!polish?.sides || !layout.portOffsets || !routeOptions || lanes || renderOptions.placement)
		return layout;
	const feedback = layoutGraph.feedback;
	const sides: readonly ConnectionEdge[] = ["top", "right", "bottom", "left"];
	let current = layout;
	for (const index of layout.routedEdges.keys()) {
		const route = current.routedEdges[index]!;
		const { source, target } = route;
		if (
			!feedback.has(route.edge.id) ||
			isSelfLoop(route) ||
			!branches(target.kind) ||
			route.pinned !== undefined ||
			route.pair !== undefined
		)
			continue;
		const line = current.edgeArrows[index]!;
		const away = (point: ScenePoint) =>
			Math.hypot(
				Math.max(source.x - point.x, 0, point.x - source.x - source.width),
				Math.max(source.y - point.y, 0, point.y - source.y - source.height),
			);
		const [vertex] = sides
			.filter(
				(side) =>
					!current.routedEdges.some(
						(other) =>
							other !== route &&
							((other.target === target && other.targetEdge === side) ||
								(other.source === target && other.sourceEdge === side)),
					),
			)
			.map((side) => ({ point: pointOnEdge(target, side), side }))
			.filter(({ point }) => away(point) < away(line.points.at(-1)!) - PORT_SPACING)
			.sort((a, b) => away(a.point) - away(b.point));
		if (!vertex) continue;
		const facing = sides.filter((side) => {
			const [from, normal] = [pointOnEdge(source, side), EDGE_NORMAL[side]];
			return (vertex.point.x - from.x) * normal.x + (vertex.point.y - from.y) * normal.y > 0;
		});
		let kept: { layout: DiagramLayout; length: number } | undefined;
		for (const sourceEdge of new Set([route.sourceEdge, ...facing])) {
			const routes = current.routedEdges.map((other, at) =>
				at === index ? { ...other, sourceEdge, targetEdge: vertex.side } : other,
			);
			const offsets = portOffsetsAt(routes, polish, current.byApproach ?? false, false);
			const again = new Set(
				routes.flatMap((other, at) =>
					at === index ||
					(["source", "target"] as const).some((endpoint) => {
						const key = connectionKey({ edgeId: other.edge.id, endpoint });
						return offsets.get(key) !== current.portOffsets!.get(key);
					})
						? [other.edge.id]
						: [],
				),
			);
			const order = routes
				.map((other, at) => ({ again: again.has(other.edge.id), at }))
				.sort((a, b) => Number(a.again) - Number(b.again))
				.map(({ at }) => at);
			const arrows = routeAllEdges(
				routes,
				"orthogonal",
				offsets,
				current.nodeShapes,
				{ ...routeOptions, midway: true },
				order,
				new Map(
					current.edgeArrows
						.filter((arrow) => !again.has(arrow.edgeId))
						.map((arrow) => [arrow.edgeId, arrow]),
				),
			);
			if (arrowCrossings(arrows) > arrowCrossings(current.edgeArrows)) continue;
			const candidate = finished({
				...current,
				edgeArrows: arrows,
				portOffsets: offsets,
				routedEdges: routes,
			});
			const points = candidate.edgeArrows[index]!.points;
			const length = routeLength(points);
			if (
				length < routeLength(line.points) - AXIS_ALIGNED_EPSILON &&
				routeBendCount(points) <= routeBendCount(line.points) &&
				(!kept || length < kept.length - AXIS_ALIGNED_EPSILON) &&
				drawsNoWorse(candidate, current, defectsOf, fewer) &&
				nearOutlines(candidate) <= nearOutlines(current)
			)
				kept = { layout: candidate, length };
		}
		if (kept) current = kept.layout;
	}
	return current;
}
