import { type DiagramLayout, type ConnectionEdge } from "../layout-types";
import { straightRuns, drawnSize, routeClearanceCount } from "../route-geometry";
import { ROUTE_STUB_LENGTH } from "../port-geometry";
import {
	segmentsFromPoints,
	type CanvasConnectorElement as ArrowSceneElement,
	type CanvasPoint as ScenePoint,
	AXIS_ALIGNED_EPSILON,
	routingQualityScale,
	sharedSegments,
} from "@sketchi/drawing";
import { routesNoWorse, detouredLines, headCrossers, exportAspect } from "../layout-defects";
import { groupBlocks, laneBlocks } from "../containers";
import { placedBranchLabels } from "../branch-labels";

export function hookedRoutes(layout: DiagramLayout): number {
	return layout.edgeArrows.filter((arrow, index) => {
		const route = layout.routedEdges[index]!;
		const runs = segmentsFromPoints(straightRuns(arrow.points)).slice(1, -1);
		return (["source", "target"] as const).some((endpoint) => {
			const node = route[endpoint];
			const side = endpoint === "source" ? route.sourceEdge : route.targetEdge;
			return runs.some((run) => {
				const [low, size, alongLow, alongSize] =
					run.orientation === "horizontal"
						? [node.y, node.height, node.x, node.width]
						: [node.x, node.width, node.y, node.height];
				const beside =
					run.staticCoordinate < low
						? low - run.staticCoordinate
						: run.staticCoordinate - low - size;
				const passed: ConnectionEdge =
					run.orientation === "horizontal"
						? run.staticCoordinate < low
							? "top"
							: "bottom"
						: run.staticCoordinate < low
							? "left"
							: "right";
				return (
					passed !== side &&
					beside > 0 &&
					beside < 2 * ROUTE_STUB_LENGTH &&
					run.min < alongLow + alongSize &&
					run.max > alongLow
				);
			});
		});
	}).length;
}

export function lowerScore(left: readonly number[], right: readonly number[]): boolean {
	const index = left.findIndex((value, at) => value !== right[at]);
	return index >= 0 && left[index]! < right[index]!;
}

export function dippedArrivals(arrows: readonly ArrowSceneElement[]): Set<string> {
	return new Set(
		arrows.flatMap((arrow) => {
			const corners = straightRuns(arrow.points);
			if (corners.length < 5) return [];
			const [from, out, along, end] = corners.slice(-4) as [
				ScenePoint,
				ScenePoint,
				ScenePoint,
				ScenePoint,
			];
			const stub = { x: end.x - along.x, y: end.y - along.y };
			const away = { x: out.x - from.x, y: out.y - from.y };
			return stub.x * away.x + stub.y * away.y < 0 &&
				Math.abs(away.x) + Math.abs(away.y) < 2 * ROUTE_STUB_LENGTH
				? [arrow.edgeId]
				: [];
		}),
	);
}

export function nearOutlines({ edgeArrows, nodeShapes }: DiagramLayout): number {
	return edgeArrows.reduce(
		(total, arrow) =>
			total +
			routeClearanceCount(
				arrow.points,
				nodeShapes,
				new Set([arrow.sourceNodeId, arrow.targetNodeId]),
			),
		0,
	);
}

export function sharedSegmentCount({
	edgeArrows,
	groups,
	lanes,
	nodeShapes,
}: DiagramLayout): number {
	const scale = routingQualityScale(
		drawnSize([...nodeShapes, ...groupBlocks(groups), ...laneBlocks(lanes)], edgeArrows),
	);
	return sharedSegments(
		edgeArrows.map((arrow) => ({ id: arrow.id, points: arrow.points })),
		scale,
	).length;
}

/**
 * No more export defects, and no more crossings, reader findings, lines
 * through a head, hooks, detours, dips, crowded labels or lines drawn along
 * one segment, and no newly extreme aspect or longer a drawing. A line moved
 * onto another reads as one line, which a reader cannot follow, even where it
 * trades a finding for the corridor it draws.
 */
export function drawsNoWorse(
	candidate: DiagramLayout,
	current: DiagramLayout,
	defectsOf: (layout: DiagramLayout) => readonly [number, number],
	fewer: (a: readonly [number, number], b: readonly [number, number]) => boolean,
): boolean {
	const [labels, currentLabels] = [candidate, current].map(labelCrowding);
	return (
		!fewer(defectsOf(current), defectsOf(candidate)) &&
		routesNoWorse(candidate, current, false, true) &&
		headCrossers(candidate).size <= headCrossers(current).size &&
		hookedRoutes(candidate) <= hookedRoutes(current) &&
		detouredLines(candidate.edgeArrows) <= detouredLines(current.edgeArrows) &&
		dippedArrivals(candidate.edgeArrows).size <= dippedArrivals(current.edgeArrows).size &&
		labels!.every((count, index) => count <= currentLabels![index]!) &&
		drawnLongSide(candidate) <= drawnLongSide(current) + AXIS_ALIGNED_EPSILON &&
		sharedSegmentCount(candidate) <= sharedSegmentCount(current)
	);
}

export function labelsNoWorse(candidate: DiagramLayout, current: DiagramLayout): boolean {
	const [placed, was] = [candidate, current].map((layout) =>
		placedBranchLabels(
			[...layout.edgeArrows],
			layout.routedEdges,
			layout.nodeShapes,
			layout.groups,
			true,
			layout.lanes,
		),
	);
	const room = new Map(was!.shortfalls.map((label) => [label.index, label.shortfall]));
	return (
		placed!.touches <= was!.touches &&
		placed!.shortfalls.every(
			(label) => label.shortfall <= (room.get(label.index) ?? 0) + AXIS_ALIGNED_EPSILON,
		)
	);
}

export function labelCrowding({
	edgeArrows,
	groups,
	lanes,
	nodeShapes,
	routedEdges,
}: DiagramLayout): [number, number] {
	const { shortfalls, touches } = placedBranchLabels(
		[...edgeArrows],
		routedEdges,
		nodeShapes,
		groups,
		true,
		lanes,
	);
	return [touches, shortfalls.reduce((total, label) => total + label.shortfall, 0)];
}

export function drawnExtent(settled: DiagramLayout): { width: number; height: number } {
	return drawnSize(
		[...settled.nodeShapes, ...groupBlocks(settled.groups), ...laneBlocks(settled.lanes)],
		settled.edgeArrows,
		placedBranchLabels(
			[...settled.edgeArrows],
			settled.routedEdges,
			settled.nodeShapes,
			settled.groups,
			true,
			settled.lanes,
		).bounds,
	);
}

/** The drawing's long side, labels included: a longer one shrinks all its text. */
export function drawnLongSide(settled: DiagramLayout): number {
	const { width, height } = drawnExtent(settled);
	return Math.max(width, height);
}

export function drawnAspect(drawn: DiagramLayout): number {
	const { width, height } = drawnExtent(drawn);
	return exportAspect(width, height);
}
