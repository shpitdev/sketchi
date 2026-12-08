import {
	type DiagramLayout,
	type ConnectionEdge,
	type RoutedEdge,
	type GroupLayout,
	type SideMove,
	type SettledLayout,
	type RoutingPolish,
} from "../layout-types";
import { straightRuns } from "../route-geometry";
import {
	slotAxis,
	OPPOSITE_EDGE,
	isSelfLoop,
	center,
	EDGE_NORMAL,
	routeEndpoints,
	connectionKey,
} from "../port-geometry";
import {
	type CanvasConnectorElement as ArrowSceneElement,
	type CanvasPoint as ScenePoint,
	AXIS_ALIGNED_EPSILON,
	type CanvasShapeElement as NodeSceneElement,
} from "@sketchi/drawing";
import { laned } from "../lane-positions";
import { branches } from "../measure";
import { type GraphLayout } from "../topology";
import { type GraphInput } from "../graph-input";
import { portOffsetsAt, portOrderOf, layoutDiagram } from "../layout-attempt";
import { routeAllEdges } from "../route-search";
import { arrowCrossings, routesNoWorse } from "../layout-defects";
import { type GraphRenderOptions } from "../graph-options";
import { hookedRoutes } from "./polish-scores";
import { branchVertices, nodeFlow, sideAssignments } from "./branch-sides";

const CROSSING_MOVES = 6;

/**
 * A layout with more crossings than this is too tangled for side changes to
 * untangle within the moves; the repair leaves it as the arrangements drew it.
 */
export const CROSSING_REPAIR_MAX_CROSSINGS = 6;

const ROUND_MOVES = 3;

const SCREENED_MOVES = 24;

/**
 * Crossing repairs (reordered ranks, moved arrivals) each route the diagram once
 * more; denser diagrams keep a single routing pass.
 */
export const CROSSING_REPAIR_MAX_EDGES = 24;

export function crossingPairs(
	arrows: readonly ArrowSceneElement[],
): { first: number; second: number; at: ScenePoint }[] {
	const runs = arrows.map((arrow) => straightRuns(arrow.points));
	const pairs: { first: number; second: number; at: ScenePoint }[] = [];
	const between = (value: number, p: number, q: number) =>
		value > Math.min(p, q) + AXIS_ALIGNED_EPSILON && value < Math.max(p, q) - AXIS_ALIGNED_EPSILON;
	for (const [first, a] of runs.entries())
		for (const [offset, b] of runs.slice(first + 1).entries())
			for (let i = 0; i + 1 < a.length; i += 1)
				for (let j = 0; j + 1 < b.length; j += 1) {
					const [p, q, r, u] = [a[i]!, a[i + 1]!, b[j]!, b[j + 1]!];
					const [h, v] =
						Math.abs(p.y - q.y) <= AXIS_ALIGNED_EPSILON &&
						Math.abs(r.x - u.x) <= AXIS_ALIGNED_EPSILON
							? [
									[p, q],
									[r, u],
								]
							: Math.abs(p.x - q.x) <= AXIS_ALIGNED_EPSILON &&
								  Math.abs(r.y - u.y) <= AXIS_ALIGNED_EPSILON
								? [
										[r, u],
										[p, q],
									]
								: [];
					if (h && v && between(v[0]!.x, h[0]!.x, h[1]!.x) && between(h[0]!.y, v[0]!.y, v[1]!.y))
						pairs.push({ first, second: first + 1 + offset, at: { x: v[0]!.x, y: h[0]!.y } });
				}
	return pairs;
}

interface CrossingMoveSearch {
	readonly diagram: GraphInput;
	readonly feedback: ReadonlySet<string>;
	readonly vertical: boolean;
	readonly along: "x" | "y";
	readonly first: RoutedEdge;
	readonly second: RoutedEdge;
	readonly routes: readonly RoutedEdge[];
	readonly groups: GroupLayout | undefined;
	readonly moves: SideMove[];
	move: SideMove;
}

/**
 * Side changes that may remove a crossing between two routes: a loop moved to
 * one side of the flow with both its ends there, the two routes trading sides
 * at a node they share, a decision's branches trading vertices, and each end
 * moved to another side, the end nearest the crossing first. No line leaves or
 * arrives by a side along the flow that faces away from its other end, so none
 * leaves a node backward or arrives from beyond it.
 */
function crossingMoves(
	layoutGraph: GraphLayout,
	first: RoutedEdge,
	second: RoutedEdge,
	at: ScenePoint,
	portOffsets: ReadonlyMap<string, number>,
	routes: readonly RoutedEdge[],
	groups: GroupLayout | undefined,
): SideMove[] {
	const diagram = layoutGraph.input;

	const vertical = diagram.layout.direction === "TB" || diagram.layout.direction === "BT";
	const search: CrossingMoveSearch = {
		along: vertical ? "y" : "x",
		diagram,
		feedback: layoutGraph.feedback,
		first,
		groups,
		move: new Map(),
		moves: [],
		routes,
		second,
		vertical,
	};
	loopsToOneSide(search);
	tradedSides(search);
	decisionMoves(search, false);
	endMoves(search, at, portOffsets);
	if (!laned(diagram)) decisionMoves(search, true);
	decisionMoves(search, false, true);
	loopsBackInto(search);
	return search.moves;
}

function lateral(search: CrossingMoveSearch, side: ConnectionEdge): boolean {
	return slotAxis(side) === search.along;
}

function mirror(search: CrossingMoveSearch, side: ConnectionEdge): ConnectionEdge {
	return lateral(search, side) ? OPPOSITE_EDGE[side] : side;
}

function movable(route: RoutedEdge): boolean {
	return !isSelfLoop(route) && route.pair === undefined && route.pinned === undefined;
}

function sideKey(endpoint: "source" | "target"): "sourceEdge" | "targetEdge" {
	return endpoint === "source" ? ("sourceEdge" as const) : ("targetEdge" as const);
}

function natural(
	search: CrossingMoveSearch,
	route: RoutedEdge,
	endpoint: "source" | "target",
	side: ConnectionEdge,
): boolean {
	const { along } = search;
	if (lateral(search, side)) return true;
	const here = center(route[endpoint])[along];
	const there = center(route[endpoint === "source" ? "target" : "source"])[along];
	return EDGE_NORMAL[side][along] * (there - here) > AXIS_ALIGNED_EPSILON;
}

function sideOf(
	search: CrossingMoveSearch,
	route: RoutedEdge,
	endpoint: "source" | "target",
): ConnectionEdge {
	return search.move.get(route.edge.id)?.[sideKey(endpoint)] ?? route[sideKey(endpoint)];
}

// In lanes an arrival never shares a side with a departure, so a line into a
// step never reads as leaving it.
function mixesRoles(search: CrossingMoveSearch): boolean {
	const { routes } = search;
	return [...search.move.keys()].some((id) => {
		const route = routes.find((candidate) => candidate.edge.id === id)!;
		return (["source", "target"] as const).some((endpoint) => {
			const other = endpoint === "source" ? "target" : "source";
			const node = route[endpoint];
			const side = sideOf(search, route, endpoint);
			return routes.some(
				(candidate) =>
					candidate !== route &&
					candidate[other] === node &&
					sideOf(search, candidate, other) === side,
			);
		});
	});
}

function addMove(search: CrossingMoveSearch, candidate: SideMove): void {
	search.move = candidate;
	const valid =
		[...candidate].every(([id, change]) => {
			const route = search.routes.find((other) => other.edge.id === id)!;
			return (
				natural(search, route, "source", change.sourceEdge ?? route.sourceEdge) &&
				natural(search, route, "target", change.targetEdge ?? route.targetEdge)
			);
		}) && !(laned(search.diagram) && mixesRoles(search));
	if (valid) search.moves.push(candidate);
}

function facingSide(node: NodeSceneElement, other: NodeSceneElement): ConnectionEdge {
	const [here, there] = [center(node), center(other)];
	return Math.abs(there.x - here.x) > Math.abs(there.y - here.y)
		? there.x > here.x
			? "right"
			: "left"
		: there.y > here.y
			? "bottom"
			: "top";
}

function loopsToOneSide(search: CrossingMoveSearch): void {
	const { feedback, first, second, vertical } = search;
	const sidesAcross: readonly ConnectionEdge[] = vertical ? ["left", "right"] : ["top", "bottom"];
	for (const route of [first, second].filter(movable)) {
		if (!feedback.has(route.edge.id)) continue;
		for (const side of [...sidesAcross].sort((a, b) =>
			a === mirror(search, route.sourceEdge) ? -1 : b === mirror(search, route.sourceEdge) ? 1 : 0,
		))
			if (route.sourceEdge !== side || route.targetEdge !== side)
				addMove(search, new Map([[route.edge.id, { sourceEdge: side, targetEdge: side }]]));
	}
}

function tradedSides(search: CrossingMoveSearch): void {
	const { first, second } = search;
	if (movable(first) && movable(second))
		for (const a of ["source", "target"] as const)
			for (const b of ["source", "target"] as const) {
				const [sideA, sideB] = [first[sideKey(a)], second[sideKey(b)]];
				if (first[a].nodeId !== second[b].nodeId || sideA === sideB) continue;
				addMove(
					search,
					new Map([
						[first.edge.id, { [sideKey(a)]: sideB }],
						[second.edge.id, { [sideKey(b)]: sideA }],
					]),
				);
			}
}

function decisionMoves(search: CrossingMoveSearch, free: boolean, loops = false): void {
	const { diagram, feedback, first, groups, routes, second } = search;
	for (const source of new Set([first, second].map((route) => route.source))) {
		if (!branches(source.kind)) continue;
		const own = routes.filter(
			(route) =>
				route.source === source && movable(route) && (loops || !feedback.has(route.edge.id)),
		);
		if (loops && !own.some((route) => feedback.has(route.edge.id))) continue;
		if (own.length < 2 || own.length > 3) continue;
		const current = own.map((route) => route.sourceEdge);
		const taken = new Set(
			routes
				.filter((route) => route.source === source && !own.includes(route) && !isSelfLoop(route))
				.map((route) => route.sourceEdge),
		);
		const vertices = free
			? branchVertices(nodeFlow(diagram, groups, source.nodeId)).filter((side) => !taken.has(side))
			: current;
		for (const order of sideAssignments(vertices, own.length)) {
			if (free && order.every((side) => current.includes(side))) continue;
			const move: SideMove = new Map(
				own.flatMap((route, index) =>
					order[index] === route.sourceEdge ? [] : [[route.edge.id, { sourceEdge: order[index]! }]],
				),
			);
			if (move.size > 0) addMove(search, move);
		}
	}
}

function endMoves(
	search: CrossingMoveSearch,
	at: ScenePoint,
	portOffsets: ReadonlyMap<string, number>,
): void {
	const ends = [search.first, search.second]
		.filter(movable)
		.flatMap((route) =>
			(["source", "target"] as const).map((endpoint) => {
				const { start, end } = routeEndpoints(route, portOffsets);
				const port = endpoint === "source" ? start : end;
				return { endpoint, route, distance: Math.abs(port.x - at.x) + Math.abs(port.y - at.y) };
			}),
		)
		.sort((a, b) => a.distance - b.distance);
	for (const { endpoint, route } of ends) {
		const current = route[sideKey(endpoint)];
		const facing = facingSide(route[endpoint], route[endpoint === "source" ? "target" : "source"]);
		for (const side of new Set([
			facing,
			mirror(search, current),
			"top",
			"right",
			"bottom",
			"left",
		] as const))
			if (side !== current)
				addMove(search, new Map([[route.edge.id, { [sideKey(endpoint)]: side }]]));
	}
}

function loopsBackInto(search: CrossingMoveSearch): void {
	for (const route of [search.first, search.second].filter(movable)) {
		if (!search.feedback.has(route.edge.id)) continue;
		const [back, into] = [
			facingSide(route.source, route.target),
			facingSide(route.target, route.source),
		];
		if (route.sourceEdge !== back && route.targetEdge !== into)
			addMove(search, new Map([[route.edge.id, { sourceEdge: back, targetEdge: into }]]));
	}
}

/**
 * Crossings a side change would leave if only the routes it touches moved: the
 * moved edges and every edge whose port shifts route again around the others
 * as they lie, then the edges they now cross route again around them. A cheap
 * first look before a move is laid out in full.
 */
function screenedCrossings(settled: SettledLayout, move: SideMove, polish: RoutingPolish): number {
	const { layout } = settled;
	if (!layout.portOffsets || !layout.routeOptions) return 0;
	const routes = layout.routedEdges.map((route) => ({ ...route, ...move.get(route.edge.id) }));
	const offsets = portOffsetsAt(
		routes,
		polish,
		portOrderOf(settled.arrangement),
		layout.lanes !== undefined,
	);
	const moved = new Set(
		routes.flatMap((route) =>
			move.has(route.edge.id) ||
			(["source", "target"] as const).some((endpoint) => {
				const key = connectionKey({ edgeId: route.edge.id, endpoint });
				return offsets.get(key) !== layout.portOffsets!.get(key);
			})
				? [route.edge.id]
				: [],
		),
	);
	const reroute = (arrows: readonly ArrowSceneElement[], again: ReadonlySet<string>) => {
		const fixed = new Map(
			arrows.flatMap((arrow) => (again.has(arrow.edgeId) ? [] : [[arrow.edgeId, arrow] as const])),
		);
		const order = routes
			.map((route, index) => ({ index, again: again.has(route.edge.id) }))
			.sort((a, b) => Number(a.again) - Number(b.again))
			.map(({ index }) => index);
		return routeAllEdges(
			routes,
			"orthogonal",
			offsets,
			layout.nodeShapes,
			{ ...layout.routeOptions!, avoidCrossings: true },
			order,
			fixed,
		);
	};
	const first = reroute(layout.edgeArrows, moved);
	const crossed = new Set(
		crossingPairs(first).flatMap(({ first: a, second: b }) => {
			const [left, right] = [routes[a]!.edge.id, routes[b]!.edge.id];
			return moved.has(left) === moved.has(right) ? [] : [moved.has(left) ? right : left];
		}),
	);
	if (crossed.size === 0) return arrowCrossings(first);
	return Math.min(arrowCrossings(first), arrowCrossings(reroute(first, crossed)));
}

export function repairCrossings(
	layoutGraph: GraphLayout,
	renderOptions: GraphRenderOptions,
	polish: RoutingPolish,
	settled: SettledLayout,
	defectsOf: (layout: DiagramLayout) => readonly [number, number],
	fewer: (a: readonly [number, number], b: readonly [number, number]) => boolean,
): SettledLayout {
	let best = settled;
	const tried = new Set<string>();

	let [layouts, screens] = [CROSSING_MOVES, SCREENED_MOVES];
	for (let improved = true; improved && layouts > 0;) {
		improved = false;
		const crossings = arrowCrossings(best.layout.edgeArrows);
		const moves = crossingPairs(best.layout.edgeArrows).flatMap(({ first, second, at }) =>
			crossingMoves(
				layoutGraph,
				best.layout.routedEdges[first]!,
				best.layout.routedEdges[second]!,
				at,
				best.layout.portOffsets ?? new Map(),
				best.layout.routedEdges,
				best.layout.groups,
			),
		);
		let round = ROUND_MOVES;
		for (const move of moves) {
			if (layouts === 0 || round === 0 || screens === 0) break;
			const sides = new Map(best.arrangement.sides);
			for (const [id, change] of move) sides.set(id, { ...sides.get(id), ...change });
			const key = JSON.stringify([...sides].sort(([a], [b]) => (a < b ? -1 : 1)));
			if (tried.has(key)) continue;
			tried.add(key);
			screens -= 1;
			if (screenedCrossings(best, move, polish) >= crossings) continue;
			[layouts, round] = [layouts - 1, round - 1];
			const arrangement = { ...best.arrangement, sides, avoidCrossings: true };
			const layout = layoutDiagram(layoutGraph, renderOptions, polish, arrangement);
			const defects = defectsOf(layout);
			if (
				!fewer(best.defects, defects) &&
				routesNoWorse(layout, best.layout, true, true, true) &&
				hookedRoutes(layout) <= hookedRoutes(best.layout)
			) {
				best = { arrangement, defects, layout };
				improved = true;
				break;
			}
		}
	}
	return best;
}
