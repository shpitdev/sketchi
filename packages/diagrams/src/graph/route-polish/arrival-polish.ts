import {
	type DiagramLayout,
	type ConnectionEdge,
	type RoutedEdge,
	type RoutingPolish,
	type RouteOptions,
} from "../layout-types";
import { straightRuns, routeLength, routeBendCount, drawnSize } from "../route-geometry";
import {
	ROUTE_STUB_LENGTH,
	slotAxis,
	OPPOSITE_EDGE,
	isSelfLoop,
	center,
	EDGE_NORMAL,
	connectionKey,
	pointOnEdge,
	PORT_SPACING,
	curvedSide,
	PORT_PADDING,
	clamp,
} from "../port-geometry";
import {
	type CanvasConnectorElement as ArrowSceneElement,
	type CanvasPoint as ScenePoint,
	AXIS_ALIGNED_EPSILON,
	type CanvasShapeElement as NodeSceneElement,
	routingQualityScale,
	routingQualityFindings,
	canvasCornerRadius,
} from "@sketchi/drawing";
import { type GraphLayout } from "../topology";
import { type GraphInput } from "../graph-input";
import { portOffsetsAt } from "../layout-attempt";
import { routeAllEdges, resideArrivals } from "../route-search";
import { arrowCrossings, readerFindingCount } from "../layout-defects";
import { type GraphRenderOptions } from "../graph-options";
import { groupBlocks, groupObstacles } from "../containers";
import { portLimit, directSegmentCrossesNode, branchLabelObstacles } from "../port-assignment";
import { dippedArrivals, drawsNoWorse } from "./polish-scores";
import { withStepMoved } from "./step-moves";

interface ArrivalPolish {
	readonly layout: DiagramLayout;
	readonly polish: RoutingPolish;
	readonly portOffsets: ReadonlyMap<string, number>;
	readonly routeOptions: RouteOptions;
	readonly feedback: ReadonlySet<string>;
	readonly routes: RoutedEdge[];
	readonly changed: Set<string>;
	readonly straightPorts: Map<string, number>;
	readonly slid: Map<string, ConnectionEdge>;
	readonly finished: (layout: DiagramLayout) => DiagramLayout;
	readonly defectsOf: (layout: DiagramLayout) => readonly [number, number];
	readonly fewer: (a: readonly [number, number], b: readonly [number, number]) => boolean;
}

export function polishArrivals(
	layoutGraph: GraphLayout,
	layout: DiagramLayout,
	finished: (layout: DiagramLayout) => DiagramLayout,
	defectsOf: (layout: DiagramLayout) => readonly [number, number],
	fewer: (a: readonly [number, number], b: readonly [number, number]) => boolean,
): DiagramLayout {
	const { edgeArrows, lanes, nodeShapes, polish, portOffsets, routeOptions } = layout;
	if (!polish?.sides || !portOffsets || !routeOptions?.readerScale || lanes) return layout;
	const routes = layout.routedEdges.map((route) => ({ ...route }));
	const drawn = [...nodeShapes, ...groupBlocks(layout.groups)];
	const scale = routingQualityScale(drawnSize(drawn, edgeArrows));
	const arrivals: ArrivalPolish = {
		changed: new Set(
			resideArrivals(layoutGraph, routes, edgeArrows, scale, "cornered").map(
				({ route }) => route.edge.id,
			),
		),
		defectsOf,
		feedback: layoutGraph.feedback,
		fewer,
		finished,
		layout,
		polish,
		portOffsets,
		routeOptions,
		routes,
		slid: new Map(),
		straightPorts: new Map(),
	};
	moveDippedArrivals(arrivals);
	straightenChangedArrivals(arrivals);
	turnArrivalsAcross(arrivals);
	markEndpointJogs(arrivals, scale);
	const { changed, slid, straightPorts } = arrivals;
	return (
		(straightPorts.size > 0 ? rerouteMoved(arrivals, routes, changed, straightPorts) : undefined) ??
		rerouteMoved(
			arrivals,
			routes.map((route) =>
				slid.has(route.edge.id) ? { ...route, targetEdge: slid.get(route.edge.id)! } : route,
			),
			new Set([...changed].filter((id) => !slid.has(id))),
			new Map(),
		) ??
		layout
	);
}

function moveDippedArrivals({ changed, feedback, layout, routes }: ArrivalPolish): void {
	const { edgeArrows } = layout;
	const dipped = dippedArrivals(edgeArrows);
	for (const [index, arrow] of edgeArrows.entries()) {
		const route = routes[index]!;
		if (
			!dipped.has(arrow.edgeId) ||
			feedback.has(route.edge.id) ||
			route.pinned?.target !== undefined
		)
			continue;
		const [before, from] = straightRuns(arrow.points).slice(-5) as [ScenePoint, ScenePoint];
		const side: ConnectionEdge =
			Math.abs(before.y - from.y) <= AXIS_ALIGNED_EPSILON
				? from.x > before.x
					? "left"
					: "right"
				: from.y > before.y
					? "top"
					: "bottom";
		const others = routes.filter(
			(other) =>
				other !== route &&
				((other.source === route.target && other.sourceEdge === side) ||
					(other.target === route.target && other.targetEdge === side)),
		);
		if (
			side === route.targetEdge ||
			(others.length > 0 &&
				(curvedSide(route.target, side) || others.some((other) => other.source === route.target)))
		)
			continue;
		route.targetEdge = side;
		changed.add(route.edge.id);
	}
}

function straightAcross(
	{ layout, routes }: ArrivalPolish,
	route: RoutedEdge,
	arrow: ArrowSceneElement,
): { inLine: boolean; source: number; target: number } | undefined {
	const { edgeArrows, nodeShapes } = layout;
	const side = OPPOSITE_EDGE[route.sourceEdge];
	const { source, target } = route;
	const axis = slotAxis(side);
	const [low, size] = axis === "x" ? [target.x, target.width] : [target.y, target.height];
	const drawnStart = arrow.points[0][axis];
	const inLine = drawnStart > low + PORT_PADDING && drawnStart < low + size - PORT_PADDING;
	const along = inLine
		? drawnStart
		: clamp(drawnStart, low + 2 * PORT_PADDING, low + size - 2 * PORT_PADDING);
	const from = center(source)[axis];
	const besides = routes.flatMap((other, at) =>
		other !== route &&
		((other.source === source && other.sourceEdge === route.sourceEdge) ||
			(other.target === source && other.targetEdge === route.sourceEdge))
			? [
					(other.source === source ? edgeArrows[at]!.points[0] : edgeArrows[at]!.points.at(-1)!)[
						axis
					],
				]
			: [],
	);
	if (
		!inLine &&
		(route.pinned !== undefined ||
			size < 4 * PORT_PADDING ||
			Math.abs(along - from) > portLimit(source, route.sourceEdge) ||
			besides.some(
				(other) =>
					Math.abs(along - other) < PORT_SPACING ||
					Math.sign(along - other) !== Math.sign(drawnStart - other),
			))
	)
		return undefined;
	const start = inLine ? arrow.points[0] : pointOnEdge(source, route.sourceEdge, along - from);
	const end = pointOnEdge(target, side, along - low - size / 2);
	const across = axis === "x" ? "y" : "x";
	return EDGE_NORMAL[side][across] * (start[across] - end[across]) <= 0 ||
		nodeShapes.some(
			(node) =>
				node.nodeId !== source.nodeId &&
				node.nodeId !== target.nodeId &&
				directSegmentCrossesNode(start, end, node),
		)
		? undefined
		: { inLine, source: along - from, target: along - low - size / 2 };
}

function runStraight(
	{ straightPorts }: ArrivalPolish,
	route: RoutedEdge,
	ports: { source: number; target: number },
): void {
	straightPorts.set(connectionKey({ edgeId: route.edge.id, endpoint: "source" }), ports.source);
	straightPorts.set(connectionKey({ edgeId: route.edge.id, endpoint: "target" }), ports.target);
}

function straightenChangedArrivals(arrivals: ArrivalPolish): void {
	const { changed, layout, routes } = arrivals;
	for (const [index, arrow] of layout.edgeArrows.entries()) {
		const route = routes[index]!;
		if (!changed.has(route.edge.id) || route.targetEdge !== OPPOSITE_EDGE[route.sourceEdge])
			continue;
		const ports = straightAcross(arrivals, route, arrow);
		if (ports) runStraight(arrivals, route, ports);
	}
}

function turnArrivalsAcross(arrivals: ArrivalPolish): void {
	const { changed, feedback, layout, routes, slid } = arrivals;
	for (const [index, arrow] of layout.edgeArrows.entries()) {
		const route = routes[index]!;
		const side = OPPOSITE_EDGE[route.sourceEdge];
		const { target } = route;
		if (
			route.targetEdge === side ||
			changed.has(route.edge.id) ||
			feedback.has(route.edge.id) ||
			route.pinned?.target !== undefined ||
			isSelfLoop(route) ||
			routes.some(
				(other) =>
					(other.target === target && other.targetEdge === side) ||
					(other.source === target && other.sourceEdge === side),
			)
		)
			continue;
		const ports = straightAcross(arrivals, route, arrow);
		if (!ports) continue;
		if (!ports.inLine) {
			slid.set(route.edge.id, route.targetEdge);
			runStraight(arrivals, route, ports);
		}
		route.targetEdge = side;
		changed.add(route.edge.id);
	}
}

function markEndpointJogs({ changed, layout, routes }: ArrivalPolish, scale: number): void {
	for (const finding of routingQualityFindings(
		layout.edgeArrows.map((arrow) => ({ id: arrow.edgeId, points: arrow.points })),
		scale,
	))
		if (finding.kind === "endpoint-jog") {
			const route = routes.find((candidate) => candidate.edge.id === finding.arrowIds[0])!;
			if (route.targetEdge === OPPOSITE_EDGE[route.sourceEdge]) changed.add(route.edge.id);
		}
}

function rerouteMoved(
	arrivals: ArrivalPolish,
	moved: RoutedEdge[],
	lines: ReadonlySet<string>,
	ports: ReadonlyMap<string, number>,
): DiagramLayout | undefined {
	const { defectsOf, fewer, finished, layout, polish, portOffsets, routeOptions } = arrivals;
	const { edgeArrows, nodeShapes } = layout;
	if (lines.size === 0) return undefined;
	const offsets = portOffsetsAt(moved, polish, layout.byApproach ?? false, false);
	for (const [key, offset] of ports) offsets.set(key, offset);
	const again = new Set(
		moved.flatMap((route) =>
			lines.has(route.edge.id) ||
			(["source", "target"] as const).some((endpoint) => {
				const key = connectionKey({ edgeId: route.edge.id, endpoint });
				return offsets.get(key) !== portOffsets.get(key);
			})
				? [route.edge.id]
				: [],
		),
	);
	const order = moved
		.map((route, index) => ({ again: again.has(route.edge.id), index }))
		.sort((a, b) => Number(a.again) - Number(b.again))
		.map(({ index }) => index);
	const candidate = finished({
		...layout,
		edgeArrows: routeAllEdges(
			moved,
			"orthogonal",
			offsets,
			nodeShapes,
			{ ...routeOptions, midway: true },
			order,
			new Map(edgeArrows.filter((arrow) => !again.has(arrow.edgeId)).map((a) => [a.edgeId, a])),
		),
		portOffsets: offsets,
		routedEdges: moved,
	});
	const measure = (arrows: readonly ArrowSceneElement[]) =>
		arrows
			.filter((arrow) => lines.has(arrow.edgeId))
			.reduce(
				(sum, arrow) => ({
					bends: sum.bends + routeBendCount(arrow.points),
					length: sum.length + routeLength(arrow.points),
				}),
				{ bends: 0, length: 0 },
			);
	const [before, after] = [measure(edgeArrows), measure(candidate.edgeArrows)];
	const [findings, currentFindings] = [candidate, layout].map((settled) =>
		readerFindingCount(settled.edgeArrows, [...settled.nodeShapes, ...groupBlocks(settled.groups)]),
	);
	const [dips, currentDips] = [candidate, layout].map(
		(settled) => dippedArrivals(settled.edgeArrows).size,
	);
	return (findings! < currentFindings! || dips! < currentDips! || after.bends < before.bends) &&
		after.length <= before.length + AXIS_ALIGNED_EPSILON &&
		drawsNoWorse(candidate, layout, defectsOf, fewer)
		? candidate
		: undefined;
}

function swingsOut(points: readonly ScenePoint[]): boolean {
	const [start, end] = [points[0]!, points.at(-1)!];
	const direct = Math.abs(end.x - start.x) + Math.abs(end.y - start.y);
	return (
		routeLength(points) >= direct + 2 * ROUTE_STUB_LENGTH &&
		points.some(
			(point) =>
				point.x < Math.min(start.x, end.x) - AXIS_ALIGNED_EPSILON ||
				point.x > Math.max(start.x, end.x) + AXIS_ALIGNED_EPSILON ||
				point.y < Math.min(start.y, end.y) - AXIS_ALIGNED_EPSILON ||
				point.y > Math.max(start.y, end.y) + AXIS_ALIGNED_EPSILON,
		)
	);
}

const ARRIVAL_PORT_STEPS = [0, -1, 1];

export function straightenArrivals(
	layout: DiagramLayout,
	finished: (layout: DiagramLayout) => DiagramLayout,
	defectsOf: (layout: DiagramLayout) => readonly [number, number],
	fewer: (a: readonly [number, number], b: readonly [number, number]) => boolean,
): DiagramLayout {
	const { lanes, nodeShapes, polish, routeOptions, routedEdges } = layout;
	if (!polish?.sides || !layout.portOffsets || !routeOptions?.readerScale || lanes) return layout;
	let current = layout;
	for (const [index, route] of routedEdges.entries()) {
		const line = current.edgeArrows[index]!;
		const { target, targetEdge } = route;
		if (
			targetEdge !== OPPOSITE_EDGE[route.sourceEdge] ||
			route.pinned?.target !== undefined ||
			routeBendCount(line.points) <= 2 ||
			!swingsOut(line.points) ||
			curvedSide(target, targetEdge) ||
			routedEdges.some(
				(other) =>
					other !== route &&
					((other.target === target && other.targetEdge === targetEdge) ||
						(other.source === target && other.sourceEdge === targetEdge)),
			)
		)
			continue;
		const key = connectionKey({ edgeId: route.edge.id, endpoint: "target" });
		const reach = portLimit(target, targetEdge);
		const fixed = new Map(
			current.edgeArrows.filter((arrow) => arrow !== line).map((arrow) => [arrow.edgeId, arrow]),
		);
		const order = routedEdges
			.map((_, at) => at)
			.sort((a, b) => Number(a === index) - Number(b === index));
		const ports = ARRIVAL_PORT_STEPS.flatMap((step) => {
			const offset = step * reach;
			if (Math.abs(offset - (current.portOffsets!.get(key) ?? 0)) <= AXIS_ALIGNED_EPSILON)
				return [];
			const offsets = new Map(current.portOffsets).set(key, offset);
			const arrows = routeAllEdges(
				routedEdges,
				"orthogonal",
				offsets,
				nodeShapes,
				{ ...routeOptions, midway: true },
				order,
				fixed,
			);
			const points = arrows[index]!.points;
			const [bends, length] = [routeBendCount(points), routeLength(points)];
			return bends < routeBendCount(line.points) &&
				length <= routeLength(line.points) + AXIS_ALIGNED_EPSILON
				? [{ arrows, bends, length, offsets }]
				: [];
		});
		const straightest = ports.sort((a, b) => a.bends - b.bends || a.length - b.length)[0];
		if (!straightest || arrowCrossings(straightest.arrows) > arrowCrossings(current.edgeArrows))
			continue;
		const candidate = finished({
			...current,
			edgeArrows: straightest.arrows,
			portOffsets: straightest.offsets,
		});
		if (drawsNoWorse(candidate, current, defectsOf, fewer)) current = candidate;
	}
	return current;
}

/**
 * The drawn layout with each line that meets a rounded node within a corner's
 * curve, nearer the corner along its side than the radius, moved along that
 * side onto its straight part: a line into the curve reads as aimed at the
 * corner. One line at a time routes again, around the others as they lie,
 * kept when the layout draws no worse. A family that draws its own boxes
 * (placed, square) keeps its lines.
 */
export function endsOffCorners(
	renderOptions: GraphRenderOptions,
	diagram: GraphInput,
	layout: DiagramLayout,
	finished: (layout: DiagramLayout) => DiagramLayout,
	defectsOf: (layout: DiagramLayout) => readonly [number, number],
	fewer: (a: readonly [number, number], b: readonly [number, number]) => boolean,
): DiagramLayout {
	const { lanes, routeOptions, routedEdges } = layout;
	if (!layout.portOffsets || !routeOptions || lanes || renderOptions.placement) return layout;
	let current = layout;
	const besides = (node: NodeSceneElement, side: ConnectionEdge, except: string) =>
		routedEdges.flatMap((other, at) =>
			(["source", "target"] as const).flatMap((endpoint) => {
				const otherSide = endpoint === "source" ? other.sourceEdge : other.targetEdge;
				if (
					other.edge.id === except ||
					other[endpoint].nodeId !== node.nodeId ||
					otherSide !== side
				)
					return [];
				const points = current.edgeArrows[at]!.points;
				const point = endpoint === "source" ? points[0] : points.at(-1)!;
				return [point[slotAxis(side)] - center(node)[slotAxis(side)]];
			}),
		);
	for (const [index, route] of routedEdges.entries()) {
		const line = current.edgeArrows[index]!;
		const ends = (["source", "target"] as const).map((endpoint) => {
			const node = route[endpoint];
			const side = endpoint === "source" ? route.sourceEdge : route.targetEdge;
			const axis = slotAxis(side);
			const point = endpoint === "source" ? line.points[0] : line.points.at(-1)!;
			const radius = node.id.startsWith("node:") ? canvasCornerRadius(node) : 0;
			const half = (axis === "x" ? node.width : node.height) / 2;
			return {
				along: point[axis] - center(node)[axis],
				curved: radius > PORT_PADDING,
				key: connectionKey({ edgeId: route.edge.id, endpoint }),
				limit: Math.max(0, half - Math.max(PORT_PADDING, radius)),
				others: besides(node, side, route.edge.id),
			};
		});
		const cornered = ends.filter(
			(end) => end.curved && Math.abs(end.along) > end.limit + AXIS_ALIGNED_EPSILON,
		);
		const roomy = (end: (typeof ends)[number], along: number) =>
			end.others.every(
				(other) =>
					Math.abs(along - other) >=
					Math.min(Math.abs(end.along - other), PORT_SPACING) - AXIS_ALIGNED_EPSILON,
			);
		if (
			cornered.length === 0 ||
			!cornered.every((end) => roomy(end, Math.sign(end.along) * end.limit))
		)
			continue;
		const offsets = new Map(current.portOffsets);
		for (const end of cornered) offsets.set(end.key, Math.sign(end.along) * end.limit);
		if (line.points.length === 2 && cornered.length === 1) {
			const [moved] = cornered;
			const other = ends.find((end) => end !== moved)!;
			const along = other.along + Math.sign(moved!.along) * moved!.limit - moved!.along;
			if (Math.abs(along) <= other.limit + AXIS_ALIGNED_EPSILON && roomy(other, along))
				offsets.set(other.key, along);
		}
		const order = routedEdges
			.map((_, at) => at)
			.sort((a, b) => Number(a === index) - Number(b === index));
		const arrows = routeAllEdges(
			routedEdges,
			"orthogonal",
			offsets,
			current.nodeShapes,
			{ ...routeOptions, midway: true },
			order,
			new Map(
				current.edgeArrows.filter((arrow) => arrow !== line).map((arrow) => [arrow.edgeId, arrow]),
			),
		);
		// A line that crosses more is no better for its straight end: it is not finished.
		if (arrowCrossings(arrows) > arrowCrossings(current.edgeArrows)) continue;
		const candidate = finished({ ...current, edgeArrows: arrows, portOffsets: offsets });
		if (drawsNoWorse(candidate, current, defectsOf, fewer)) current = candidate;
	}
	return current;
}

const CENTERED_PORT_TRIES = 3;

interface LoneArrivalCentering {
	readonly layout: DiagramLayout;
	readonly routeOptions: RouteOptions;
	readonly scale: number;
	readonly finished: (layout: DiagramLayout) => DiagramLayout;
	readonly defectsOf: (layout: DiagramLayout) => readonly [number, number];
	readonly fewer: (a: readonly [number, number], b: readonly [number, number]) => boolean;
}

/**
 * The drawn layout with each bent line that alone meets its target's flat
 * side, in the outer quarter of that side, moved along it to the port nearest
 * the middle from which it routes with no more bends and no longer than the
 * move: the middle, else just past what blocks its last run there, such as a
 * group's name, where nothing else does. A line that lands by a corner reads
 * as aimed at it. One line at a time routes again, around the others as they
 * lie, its step moved clear of its ends where the new port brings one near
 * (withStepMoved), kept when the layout draws no worse and passes no nearer a
 * node.
 */
export function centerLoneArrivals(
	renderOptions: GraphRenderOptions,
	diagram: GraphInput,
	layout: DiagramLayout,
	finished: (layout: DiagramLayout) => DiagramLayout,
	defectsOf: (layout: DiagramLayout) => readonly [number, number],
	fewer: (a: readonly [number, number], b: readonly [number, number]) => boolean,
): DiagramLayout {
	const { groups, lanes, nodeShapes, polish, routeOptions, routedEdges } = layout;
	if (!polish?.sides || !layout.portOffsets || !routeOptions || lanes || renderOptions.placement)
		return layout;
	const centering: LoneArrivalCentering = {
		defectsOf,
		fewer,
		finished,
		layout,
		routeOptions,
		scale: routingQualityScale(
			drawnSize([...nodeShapes, ...groupBlocks(groups)], layout.edgeArrows),
		),
	};
	let current = layout;
	for (const [index, route] of routedEdges.entries()) {
		const line = current.edgeArrows[index]!;
		const { target, targetEdge: side } = route;
		if (
			isSelfLoop(route) ||
			route.pinned?.target !== undefined ||
			routeBendCount(line.points) === 0 ||
			curvedSide(target, side) ||
			routedEdges.some(
				(other) =>
					other !== route &&
					((other.target === target && other.targetEdge === side) ||
						(other.source === target && other.sourceEdge === side)),
			)
		)
			continue;
		const centered = centeredPorts(centering, current, route, line);
		if (centered)
			current =
				centeredArrival(centering, current, index, route, line, centered.along, centered.ports) ??
				current;
	}
	return current;
}

function centeredPorts(
	{ layout }: LoneArrivalCentering,
	current: DiagramLayout,
	route: RoutedEdge,
	line: ArrowSceneElement,
): { along: number; ports: number[] } | undefined {
	const { groups, routedEdges } = layout;
	const { source, target, targetEdge: side } = route;
	const [axis, across] = slotAxis(side) === "x" ? (["x", "y"] as const) : (["y", "x"] as const);
	const middle = center(target)[axis];
	const half = (axis === "x" ? target.width : target.height) / 2;
	const end = line.points.at(-1)!;
	const along = end[axis] - middle;
	if (Math.abs(along) <= (3 / 4) * half) return undefined;
	const radius = target.id.startsWith("node:") ? canvasCornerRadius(target) : 0;
	const limit = Math.min(half - Math.max(PORT_PADDING, radius), (3 / 4) * half);
	const last = straightRuns(line.points).at(-2)!;
	const [near, far] = [Math.min(last[across], end[across]), Math.max(last[across], end[across])];
	const [size, depth] =
		axis === "x" ? (["width", "height"] as const) : (["height", "width"] as const);
	const blockers = [
		...current.nodeShapes.filter(
			(node) => node.nodeId !== target.nodeId && node.nodeId !== source.nodeId,
		),
		...groupObstacles(groups, route),
		...branchLabelObstacles(routedEdges, current.portOffsets!).filter(
			(label) => label.nodeId !== `branch-label:${route.edge.id}`,
		),
	].filter(
		(box) =>
			box[across] < far &&
			box[across] + box[depth] > near &&
			box[axis] < middle + half &&
			box[axis] + box[size] > middle - half,
	);
	const ports = [
		...new Set([
			0,
			...blockers.flatMap((box) => [
				box[axis] - PORT_SPACING - middle,
				box[axis] + box[size] + PORT_SPACING - middle,
			]),
		]),
	]
		.filter(
			(offset) =>
				Math.abs(offset) <= limit + AXIS_ALIGNED_EPSILON &&
				Math.abs(offset) < Math.abs(along) - AXIS_ALIGNED_EPSILON &&
				!blockers.some(
					(box) => box[axis] < middle + offset && box[axis] + box[size] > middle + offset,
				),
		)
		.sort((a, b) => Math.abs(a) - Math.abs(b))
		.slice(0, CENTERED_PORT_TRIES);
	return { along, ports };
}

function centeredArrival(
	centering: LoneArrivalCentering,
	current: DiagramLayout,
	index: number,
	route: RoutedEdge,
	line: ArrowSceneElement,
	along: number,
	ports: readonly number[],
): DiagramLayout | undefined {
	const { defectsOf, fewer, finished, routeOptions, scale } = centering;
	const { routedEdges } = centering.layout;
	const key = connectionKey({ edgeId: route.edge.id, endpoint: "target" });
	const fixed = new Map(
		current.edgeArrows.filter((arrow) => arrow !== line).map((arrow) => [arrow.edgeId, arrow]),
	);
	const order = routedEdges
		.map((_, at) => at)
		.sort((a, b) => Number(a === index) - Number(b === index));
	for (const offset of ports) {
		const offsets = new Map(current.portOffsets).set(key, offset);
		const arrows = routeAllEdges(
			routedEdges,
			"orthogonal",
			offsets,
			current.nodeShapes,
			{ ...routeOptions, midway: true },
			order,
			fixed,
		);
		const points = arrows[index]!.points;
		if (
			routeBendCount(points) > routeBendCount(line.points) ||
			routeLength(points) >
				routeLength(line.points) + Math.abs(offset - along) + AXIS_ALIGNED_EPSILON
		)
			continue;
		const kept = withStepMoved(
			{ ...current, edgeArrows: arrows, portOffsets: offsets },
			index,
			current,
			scale,
			defectsOf,
			fewer,
			finished,
		);
		if (kept) return kept;
	}
	return undefined;
}
