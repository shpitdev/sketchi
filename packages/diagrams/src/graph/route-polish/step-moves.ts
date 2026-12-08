import { type DiagramLayout } from "../layout-types";
import { straightRuns, drawnSize, compactPoints } from "../route-geometry";
import { PORT_SPACING, portJogSteps, isSelfLoop } from "../port-geometry";
import {
	type CanvasPoint as ScenePoint,
	AXIS_ALIGNED_EPSILON,
	routingQualityScale,
	routingJogReach,
	routingWideBend,
} from "@sketchi/drawing";
import { type GraphInput } from "../graph-input";
import { keepsStubs } from "../route-search";
import { arrowCrossings } from "../layout-defects";
import { type GraphRenderOptions } from "../graph-options";
import { groupBlocks } from "../containers";
import { drawsNoWorse, nearOutlines } from "./polish-scores";

/**
 * A line's corners with its first sideways step that reads as a port jog
 * (portJogSteps) moved along the runs either side of it: midway between the
 * turns those runs start and end at, else just past the reach of the end it
 * sits within, away from that end, each a port's spacing or more from where
 * it was. Each keeps the line's stubs and jogs less as a whole.
 * A step beside an arrowhead or a port reads as a jog into it.
 */
function movedSteps(
	points: readonly ScenePoint[],
	reach: number,
	wide: number,
): [ScenePoint, ...ScenePoint[]][] {
	const corners = straightRuns(points);
	const jogs = portJogSteps(corners, reach, wide);
	const index = jogs[0];
	if (index === undefined) return [];
	const [before, from, to, after] = corners.slice(index - 1, index + 3) as [
		ScenePoint,
		ScenePoint,
		ScenePoint,
		ScenePoint,
	];
	const [axis, across] =
		Math.abs(before.y - from.y) <= AXIS_ALIGNED_EPSILON
			? (["x", "y"] as const)
			: (["y", "x"] as const);
	const heading = Math.sign(from[axis] - before[axis]);
	const [start, end] = [corners[0]!, corners.at(-1)!];
	const past = (point: ScenePoint, turn: ScenePoint, away: number) => {
		const room = reach ** 2 - (point[across] - turn[across]) ** 2;
		return Math.hypot(point.x - turn.x, point.y - turn.y) > reach || room < 0
			? []
			: [point[axis] + away * (Math.sqrt(room) + 1)];
	};
	const nearest = [...past(end, to, -heading), ...past(start, from, heading)].sort(
		(a, b) => Math.abs(a - from[axis]) - Math.abs(b - from[axis]),
	);
	return [...new Set([(before[axis] + after[axis]) / 2, ...nearest].map(Math.round))].flatMap(
		(at) => {
			// A step moved less than a port's spacing reads where it was.
			if (
				Math.abs(at - from[axis]) < PORT_SPACING ||
				Math.sign(at - before[axis]) !== heading ||
				Math.sign(after[axis] - at) !== heading
			)
				return [];
			const moved = corners.map((point, turn) =>
				turn === index || turn === index + 1 ? { ...point, [axis]: at } : point,
			);
			return keepsStubs(corners, moved) && portJogSteps(moved, reach, wide).length < jogs.length
				? [compactPoints(moved)]
				: [];
		},
	);
}

/**
 * The first of a layout's variants with one line's step moved clear of its
 * ends (movedSteps), then, when `finished` is given, the layout itself, each
 * finished, that crosses no more lines than `current`, draws no worse and
 * passes no nearer a node. A step moved within a finished layout keeps it
 * finished enough: the last clearance pass follows every polish.
 */
export function withStepMoved(
	layout: DiagramLayout,
	index: number,
	current: DiagramLayout,
	scale: number,
	defectsOf: (layout: DiagramLayout) => readonly [number, number],
	fewer: (a: readonly [number, number], b: readonly [number, number]) => boolean,
	finished?: (layout: DiagramLayout) => DiagramLayout,
): DiagramLayout | undefined {
	const { edgeArrows } = layout;
	const variants = [
		...movedSteps(edgeArrows[index]!.points, routingJogReach(scale), routingWideBend(scale)).map(
			(points) => edgeArrows.map((arrow, at) => (at === index ? { ...arrow, points } : arrow)),
		),
		...(finished ? [edgeArrows] : []),
	];
	for (const arrows of variants) {
		if (arrowCrossings(arrows) > arrowCrossings(current.edgeArrows)) continue;
		const candidate = finished
			? finished({ ...layout, edgeArrows: arrows })
			: { ...layout, edgeArrows: arrows };
		if (
			drawsNoWorse(candidate, current, defectsOf, fewer) &&
			nearOutlines(candidate) <= nearOutlines(current)
		)
			return candidate;
	}
	return undefined;
}

export function stepsClearOfEnds(
	renderOptions: GraphRenderOptions,
	diagram: GraphInput,
	layout: DiagramLayout,
	defectsOf: (layout: DiagramLayout) => readonly [number, number],
	fewer: (a: readonly [number, number], b: readonly [number, number]) => boolean,
): DiagramLayout {
	const { groups, lanes, nodeShapes, polish, routedEdges } = layout;
	if (!polish?.sides || lanes || renderOptions.placement) return layout;
	const scale = routingQualityScale(
		drawnSize([...nodeShapes, ...groupBlocks(groups)], layout.edgeArrows),
	);
	let current = layout;
	for (const [index, route] of routedEdges.entries())
		if (!isSelfLoop(route))
			current = withStepMoved(current, index, current, scale, defectsOf, fewer) ?? current;
	return current;
}
