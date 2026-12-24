import { type CanvasPoint, SKETCHI_DIAGRAM_PALETTE } from "@sketchi/drawing";
import {
	bindableShape,
	boundRoute,
	excalidrawBoundPoint,
	excalidrawFixedGlobalPoint,
	excalidrawFocusThrough,
	excalidrawOutlineDistance,
	excalidrawOutlineHit,
	type BindableShape,
	type ExcalidrawPoint,
} from "@sketchi/drawing/excalidraw";
import { Predicate } from "effect";

import { arrowsUnderRings, withLabelsClear, withLabelsOnArrows } from "./arrow-labels";
import { isTightTo, overlaps } from "./clear-label-place";
import {
	type ConnectorEnd,
	crosses,
	crowdsLabel,
	crossings,
	type Ends,
	foldedRoute,
	followedRoute,
	FULL_MARKER_RUN,
	hasKink,
	type LabelAnchor,
	labelAnchor,
	type Lanes,
	lanesBesideLabels,
	labelAnchorAt,
	type Line,
	lineOf,
	isSameRoute,
	LONGEST_DETOUR,
	reattachedRoute,
	RINGED_STUB,
	ringedRoute,
	type Route,
	routeAround,
	routeBetween,
	routeLength,
	routeOnFreePorts,
	routesOnRows,
	sharesRun,
	squaredOff,
	type Surroundings,
} from "./connector-routes";
import {
	type ArrowRings,
	crowdRings,
	crowdsMarks,
	crowdsStroke,
	isLongEnoughForRings,
	type MarkerStrokes,
	markerStrokes,
	newlyCrowdedRings,
	ringedEndsByArrow,
	ringsByArrow,
	roomForMarkers,
	squeezesRings,
	turnsAtMarker,
	TOUCHING_MARKS,
	withEndMarksOnArrows,
} from "./end-marks";
import { isPlacedForReader, isPutByHand, labelInPlace, unclearedLabel } from "./label-places";
import {
	endlessRow,
	isLoop,
	loopOn,
	loopSide,
	messageRoutes,
	roomyRow,
	rowsWithin,
	SIDE_MARGIN,
} from "./message-routes";
import {
	type EarlierRoute,
	routeBeforeDetour,
	withDetourFrom,
	withoutDetour,
} from "./route-detours";
import {
	type ArrowEnd,
	type Binding,
	bindingOf,
	boundElementsOf,
	type Box,
	boxOf,
	changed,
	composedShapeOf,
	containerIdOf,
	drawnBoxOf,
	type DrawingScene,
	elementById,
	angleOf,
	ARROW_ENDS,
	isActivation,
	isArrow,
	isHeld,
	isLocked,
	isObstacle,
	isOnSequence,
	isSketchiMade,
	isText,
	labelOf,
	localPointsOf,
	middleOfBox,
	numberOr,
	rendererRoleOf,
	replaced,
	routeFields,
	routeOf,
	type SceneElement,
	sequenceHeaderIdOf,
	shifted,
	stringOr,
} from "./scene-elements";
import { avoidable, holds, runsThrough } from "./shape-crossings";

const SETTLE_PASSES = 8;
const LARGEST_GAP = 20;
const NEW_BINDING_GAP = 1;
const SHAPE_GAP = 8;
const LINE_GAP = 16;
const LOOP_ROOM = 24;
const LARGEST_OUTSET = 0.01;
const NOWHERE: CanvasPoint = { x: 0, y: 0 };
const ROW_ROLES = new Set(["class-box", "er-table"]);
const NO_RINGS: ReadonlySet<ArrowEnd> = new Set();

export interface Joined {
	readonly end: SceneElement | undefined;
	readonly start: SceneElement | undefined;
}

const isElbow = (arrow: SceneElement) => arrow["elbowed"] === true;
/** Excalidraw's newer files hold an end to a point of its shape instead of a focus and a gap. */
const isHeldToPoint = (binding: Binding | undefined) => binding?.["mode"] !== undefined;

const isCurved = (arrow: SceneElement) =>
	!isElbow(arrow) && (arrow["roundness"] ?? null) !== null && localPointsOf(arrow).length > 2;

/** Whether an arrow turns square corners around shapes; any other keeps the bends a person gave it. */
export const isRouted = (arrow: SceneElement) =>
	isElbow(arrow) ||
	(isSketchiMade(arrow) &&
		!isHeldToPoint(bindingOf(arrow, "start")) &&
		!isHeldToPoint(bindingOf(arrow, "end")));

const joinedAt = (scene: DrawingScene, arrow: SceneElement, end: ArrowEnd) => {
	const binding = bindingOf(arrow, end);
	return binding && elementById(scene, binding.elementId);
};

export const joinedBy = (scene: DrawingScene, arrow: SceneElement): Joined => ({
	end: joinedAt(scene, arrow, "end"),
	start: joinedAt(scene, arrow, "start"),
});

function connectorEnd(shape: SceneElement | undefined, point: CanvasPoint): ConnectorEnd {
	if (!shape) return { ...point, height: 0, id: "", outline: "rectangle", width: 0 };
	const isTurned = angleOf(shape) !== 0;
	const outline =
		composedShapeOf(shape) ??
		(!isTurned && (shape.type === "ellipse" || shape.type === "diamond")
			? shape.type
			: "rectangle");
	return { ...(isTurned ? drawnBoxOf(shape) : boxOf(shape)), id: shape.id, outline };
}

const obstaclesOf = (scene: DrawingScene): ConnectorEnd[] =>
	scene.elements.filter(isObstacle).map((element) => connectorEnd(element, NOWHERE));

const linesOf = (elements: readonly SceneElement[]): Map<string, Line> =>
	new Map(elements.filter(isArrow).map((arrow) => [arrow.id, lineOf(routeOf(arrow))]));

const withoutEnds = <Shape extends { readonly id: string }>(
	shapes: readonly Shape[],
	{ end, start }: Joined,
) => shapes.filter(({ id }) => id !== start?.id && id !== end?.id);

function surroundingsOf(scene: DrawingScene, arrow: SceneElement, ends: Joined): Surroundings {
	return {
		boxes: withoutEnds(obstaclesOf(scene), ends),
		lines: linesOf(scene.elements.filter(({ id }) => id !== arrow.id)),
	};
}

function mergedBinding(old: Binding | undefined, next: object | null): object | null {
	if (!next || !old) return next;
	if (!isHeldToPoint(old)) return { ...old, ...next };
	return "fixedPoint" in next ? { ...old, fixedPoint: next.fixedPoint } : old;
}

function withoutFixedPoint(binding: Binding | undefined): Binding | undefined {
	if (!binding || isHeldToPoint(binding)) return binding;
	const { fixedPoint: _, ...rest } = binding;
	return { ...rest, elementId: binding.elementId };
}

/** Lays a square or curved arrow along `route`, with the bindings Excalidraw keeps it by. */
function laidAlong(
	arrow: SceneElement,
	route: Route,
	{ end, start }: Joined,
	elbowed = isElbow(arrow),
): SceneElement {
	const bound = boundRoute({
		curved: isCurved(arrow),
		elbowed,
		endId: end?.id,
		endShape: end,
		points: route,
		startId: start?.id,
		startShape: start,
	});
	const placed = routeFields(bound.points.map(([x, y]) => ({ x, y })));
	const held = (at: ArrowEnd) =>
		bound.elbowed ? bindingOf(arrow, at) : withoutFixedPoint(bindingOf(arrow, at));
	return changed(withoutDetour(arrow), {
		...placed,
		elbowed: bound.elbowed,
		endBinding: mergedBinding(held("end"), bound.endBinding),
		roundness: isCurved(arrow) ? arrow["roundness"] : bound.roundness,
		startBinding: mergedBinding(held("start"), bound.startBinding),
		...(bound.elbowed
			? { endIsSpecial: null, fixedSegments: bound.fixedSegments, startIsSpecial: null }
			: "fixedSegments" in arrow
				? { fixedSegments: null }
				: {}),
	});
}

const asPair = ({ x, y }: CanvasPoint): ExcalidrawPoint => [x, y];

function isFixedPoint(value: unknown): value is ExcalidrawPoint {
	return Array.isArray(value) && value.length === 2 && value.every(Predicate.isNumber);
}

/** The point on the way to `aim` that is `gap` away from the shape's outline. */
function pointBeside(
	shape: BindableShape,
	from: ExcalidrawPoint,
	aim: ExcalidrawPoint,
	gap: number,
): ExcalidrawPoint | null {
	const hit = excalidrawOutlineHit(shape, from, aim);
	if (!hit) return null;
	const length = Math.hypot(from[0] - hit[0], from[1] - hit[1]) || 1;
	const [x, y] = [(from[0] - hit[0]) / length, (from[1] - hit[1]) / length];
	let along = gap;
	let point = hit;
	for (let pass = 0; pass < SETTLE_PASSES; pass += 1) {
		point = [hit[0] + x * along, hit[1] + y * along];
		along += gap - (excalidrawOutlineDistance(shape, point) ?? gap);
	}
	return point;
}

/** Where Excalidraw puts an end bound to `shape`, seen from the point before it. */
function boundPoint(
	binding: Binding,
	was: { readonly point: CanvasPoint; readonly shape: SceneElement },
	shape: SceneElement,
	neighbour: CanvasPoint,
	point: CanvasPoint,
): CanvasPoint {
	const [target, before] = [bindableShape(shape), bindableShape(was.shape)];
	const fixedPoint = binding["fixedPoint"];
	const [from, to] = [middleOfBox(drawnBoxOf(was.shape)), middleOfBox(drawnBoxOf(shape))];
	const carried = { x: was.point.x + to.x - from.x, y: was.point.y + to.y - from.y };
	if (!target || !before) return carried;
	const pointOf = (found: ExcalidrawPoint | null) =>
		found ? { x: found[0], y: found[1] } : carried;
	if (isHeldToPoint(binding)) {
		if (!isFixedPoint(fixedPoint)) return carried;
		const held = excalidrawFixedGlobalPoint(target, fixedPoint);
		if (binding["mode"] !== "orbit") return { x: held[0], y: held[1] };
		const gap = excalidrawOutlineDistance(before, asPair(was.point)) ?? 0;
		return pointOf(
			pointBeside(target, asPair(neighbour), held, Math.min(LARGEST_GAP, Math.max(0, gap))),
		);
	}
	const aim = { focus: numberOr(binding["focus"], 0), gap: numberOr(binding["gap"], 0) };
	return pointOf(excalidrawBoundPoint(target, aim, asPair(neighbour), asPair(point)));
}

const isInside = (shape: SceneElement, point: CanvasPoint) => {
	const target = bindableShape(shape);
	return target !== undefined && (excalidrawOutlineDistance(target, asPair(point)) ?? 0) < 0;
};

/** How many bends next to an end its shape has moved over; aimed from there, the end lands inside. */
function newlyCovered(
	bends: Route,
	binding: Binding | undefined,
	was: SceneElement | undefined,
	now: SceneElement | undefined,
): number {
	if (binding?.["mode"] !== "orbit" || !was || !now) return 0;
	const clear = bends.findIndex((bend) => !isInside(now, bend) || isInside(was, bend));
	return clear === -1 ? bends.length : clear;
}

/** Moves only the ends of an arrow a person drew, and keeps the bends its shapes do not cover. */
function withEndsFollowing(
	arrow: SceneElement,
	was: Joined,
	now: Joined,
	loose: CanvasPoint,
): SceneElement {
	const route = routeOf(arrow);
	const bends = route.slice(1, -1);
	const fromStart = newlyCovered(bends, bindingOf(arrow, "start"), was.start, now.start);
	const kept = bends.slice(fromStart);
	const fromEnd = newlyCovered(kept.toReversed(), bindingOf(arrow, "end"), was.end, now.end);
	const before = [route[0]!, ...kept.slice(0, kept.length - fromEnd), route.at(-1)!];
	const points = [...before];
	const last = points.length - 1;
	const ends = [
		{ binding: bindingOf(arrow, "start"), index: 0, now: now.start, step: 1, was: was.start },
		{ binding: bindingOf(arrow, "end"), index: last, now: now.end, step: -1, was: was.end },
	];
	for (const { binding, index, now: shape, was: old } of ends) {
		const point = before[index]!;
		if (!binding || !shape || !old) {
			points[index] = { x: point.x + loose.x, y: point.y + loose.y };
			continue;
		}
		const [from, to] = [middleOfBox(drawnBoxOf(old)), middleOfBox(drawnBoxOf(shape))];
		points[index] = { x: point.x + to.x - from.x, y: point.y + to.y - from.y };
	}
	for (let pass = 0; pass < SETTLE_PASSES; pass += 1) {
		let travelled = 0;
		for (const { binding, index, now: shape, step, was: old } of ends) {
			if (!binding || !shape || !old) continue;
			const next = boundPoint(
				binding,
				{ point: before[index]!, shape: old },
				shape,
				points[index + step]!,
				points[index]!,
			);
			travelled = Math.max(
				travelled,
				Math.hypot(next.x - points[index]!.x, next.y - points[index]!.y),
			);
			points[index] = next;
		}
		if (travelled < 0.01) break;
	}
	return changed(arrow, routeFields(points));
}

const isSameBox = (a: SceneElement, b: SceneElement) => {
	const [one, two] = [boxOf(a), boxOf(b)];
	return (
		one.x === two.x &&
		one.y === two.y &&
		one.width === two.width &&
		one.height === two.height &&
		angleOf(a) === angleOf(b)
	);
};

/** How far an end is carried whole, or undefined when its shape was also resized. */
function carriedBy(
	was: SceneElement | undefined,
	now: SceneElement | undefined,
	loose: CanvasPoint,
): CanvasPoint | undefined {
	if (!was || !now) return loose;
	const [from, to] = [boxOf(was), boxOf(now)];
	return from.width === to.width && from.height === to.height && angleOf(was) === angleOf(now)
		? { x: to.x - from.x, y: to.y - from.y }
		: undefined;
}

interface Following {
	readonly arrow: SceneElement;
	readonly loose: CanvasPoint;
	readonly now: Joined;
	readonly was: Joined;
}

/** An arrow whose ends go the same way keeps its whole route, or undefined when it must be drawn anew. */
function carriedWhole({ arrow, loose, now, was }: Following): SceneElement | undefined {
	if (localPointsOf(arrow).length < 2) return shifted(arrow, loose);
	const [start, end] = [carriedBy(was.start, now.start, loose), carriedBy(was.end, now.end, loose)];
	return start && end && start.x === end.x && start.y === end.y ? shifted(arrow, start) : undefined;
}

const holdsRows = ({ end, start }: Joined) =>
	[start, end].every((shape) => shape && ROW_ROLES.has(rendererRoleOf(shape) ?? ""));

/** Whether an arrow is a relationship between two tables. */
export const joinsTables = ({ end, start }: Joined) =>
	[start, end].every((shape) => shape && rendererRoleOf(shape) === "er-table");

const hasRoomForRings = (
	points: Route,
	ends: Ends,
	{ boxes }: Surroundings,
	ringed: ReadonlySet<ArrowEnd>,
) =>
	isLongEnoughForRings(points, ringed.size) &&
	!crowdsMarks(points, avoidable(boxes, ends), ringed, ends);

/** The rings an arrow has and those of the arrows round it. */
export interface RingsAround {
	readonly ends: ReadonlySet<ArrowEnd>;
	/** Where the arrow's own rings would be on a route. */
	readonly middlesOn: (route: Route) => readonly CanvasPoint[];
	/** The middles of the other arrows' rings. */
	readonly others: readonly CanvasPoint[];
}

/** Whether a route or its rings come too near another arrow's rings, or its rings another's line. */
function isAmongRings(
	route: Route,
	{ middlesOn, others }: RingsAround,
	lines: Surroundings["lines"],
): boolean {
	const middles = middlesOn(route);
	return (
		crowdRings(middles, others) ||
		others.some((ring) => crowdsStroke(ring, route)) ||
		middles.some((ring) => [...lines.values()].some(({ points }) => crowdsStroke(ring, points)))
	);
}

/** Tells the routes that keep clear of rings, their own included, and of other arrows' labels. */
const clearAmongRings =
	(ends: Ends, around: Surroundings, rings: RingsAround, labels: readonly Box[]) =>
	(points: Route) =>
		!isAmongRings(points, rings, around.lines) &&
		!labels.some((label) => crosses(lineOf(points), label)) &&
		hasRoomForRings(points, ends, around, rings.ends);

const RING_SIZE = 12;

/** Whether a route or its rings leave too little space beside other arrows' labels. */
const crowdsLabels = (route: Route, { middlesOn }: RingsAround, labels: readonly Box[]) => {
	const line = lineOf(route);
	const rings = middlesOn(route).map(({ x, y }) => ({
		height: RING_SIZE,
		width: RING_SIZE,
		x: x - RING_SIZE / 2,
		y: y - RING_SIZE / 2,
	}));
	return labels.some(
		(label) => crowdsLabel(line, label) || rings.some((ring) => isTightTo(label, ring)),
	);
};

/** The labels of a drawing's other arrows. */
const otherLabelBoxes = (scene: DrawingScene, { id }: SceneElement): readonly Box[] =>
	scene.elements.flatMap((element) => {
		const label = isArrow(element) && element.id !== id && labelOf(scene, element.id);
		return label ? [boxOf(label)] : [];
	});

/** The lines of the other arrows that join the same two shapes, either way round. */
function linesBetweenSame(
	scene: DrawingScene,
	{ id }: SceneElement,
	{ end, start }: Joined,
	lines: Surroundings["lines"],
): readonly Line[] {
	const joined = [start?.id, end?.id];
	return scene.elements.filter(isArrow).flatMap((other) => {
		const line = lines.get(other.id);
		const ends = ARROW_ENDS.map((at) => bindingOf(other, at)?.elementId);
		const isSame = [ends, ends.toReversed()].some((pair) =>
			pair.every((shapeId, index) => shapeId === joined[index]),
		);
		return line && isSame && other.id !== id ? [line] : [];
	});
}

/** How many of these others join the same shapes with the same markers and label. */
function countSame(
	scene: DrawingScene,
	copy: SceneElement,
	among: readonly SceneElement[],
): number {
	const saysOf = (arrow: SceneElement) =>
		JSON.stringify([
			...ARROW_ENDS.map((end) => bindingOf(arrow, end)?.elementId),
			...ARROW_ENDS.map((end) => arrow[`${end}Arrowhead`]),
			labelOf(scene, arrow.id)?.["text"],
		]);
	const says = saysOf(copy);
	const others = among.filter((other) => isArrow(other) && other.id !== copy.id);
	return others.filter((other) => saysOf(other) === says).length;
}

/** How often a route crosses the one of these lines it crosses most. */
const mostCrossed = (points: Route, siblings: readonly Line[]) =>
	Math.max(0, ...siblings.map((line) => crossings(lineOf(points), new Map([["", line]]))));

/**
 * A clear way without a long detour that crosses none of these lines, or none of them twice where
 * there is no such way. It costs less than `drawn`, unless that has no room for its markers. A copy
 * may cost more to keep off them where it crosses fewer lines in all, and have shorter end runs.
 */
function routeOffLines(
	drawn: Route,
	siblings: readonly Line[],
	ends: Ends,
	around: Surroundings,
	isClear: (points: Route) => boolean,
	isCopy = false,
): Route | undefined {
	const longest = routeLength(drawn) + LONGEST_DETOUR;
	const isApart = (points: Route, most: number) =>
		mostCrossed(points, siblings) <= most &&
		!hasKink(points) &&
		routeLength(points) <= longest &&
		isClear(points);
	const crossingAtMost = (most: number) =>
		routeOnFreePorts(
			ends,
			around,
			(points) => isApart(points, most),
			turnsAtMarker(drawn) ? undefined : drawn,
		);
	const crossed = crossings(lineOf(drawn), around.lines);
	const atAnyCost = () =>
		routeOnFreePorts(
			ends,
			around,
			(points) => crossings(lineOf(points), around.lines) < crossed && isApart(points, 0),
			undefined,
			FULL_MARKER_RUN,
		);
	return (
		crossingAtMost(0) ??
		(isCopy ? atAnyCost() : undefined) ??
		(mostCrossed(drawn, siblings) > 1 ? crossingAtMost(1) : undefined)
	);
}

/**
 * A clear way without a long detour that crosses none of `siblings` more. It crosses fewer lines and
 * costs less than `drawn`. Where that runs on a ring or label or is too short for its rings, the way
 * may cross as many, and have shorter end runs: the first of `endRuns` that gives one.
 */
function routeCrossingFewer(
	drawn: Route,
	siblings: readonly Line[],
	ends: Ends,
	around: Surroundings,
	isClear: (points: Route) => boolean,
	isOnMark: boolean,
	extraLanes?: Lanes,
	endRuns: readonly number[] = isOnMark ? [RINGED_STUB, FULL_MARKER_RUN] : [RINGED_STUB],
): Route | undefined {
	const longest = routeLength(drawn) + LONGEST_DETOUR;
	const crossedMost = mostCrossed(drawn, siblings);
	const most = crossings(lineOf(drawn), around.lines) - (isOnMark ? 0 : 1);
	for (const endRun of endRuns) {
		const way = routeOnFreePorts(
			ends,
			around,
			(points) =>
				crossings(lineOf(points), around.lines) <= most &&
				mostCrossed(points, siblings) <= crossedMost &&
				!hasKink(points) &&
				routeLength(points) <= longest &&
				isClear(points),
			isOnMark ? undefined : drawn,
			endRun,
			extraLanes,
		);
		if (way) return way;
	}
	return undefined;
}

/** Where the marker at one end of a relationship stands on a side of its table. */
interface TableMarker extends MarkerStrokes {
	readonly along: number;
	readonly arrowId: string;
	readonly end: ArrowEnd;
	/** The table and which way the line leaves it. */
	readonly side: string;
}

function tableMarker(
	arrow: SceneElement,
	end: ArrowEnd,
	route: Route,
	table: SceneElement,
): TableMarker {
	const outward = end === "start" ? route : route.toReversed();
	const [tip, bend] = [outward[0]!, outward[1]!];
	const isUpright = Math.abs(bend.y - tip.y) > Math.abs(bend.x - tip.x);
	const way = isUpright ? `y${Math.sign(bend.y - tip.y)}` : `x${Math.sign(bend.x - tip.x)}`;
	return {
		...markerStrokes(outward, arrow[`${end}Arrowhead`]),
		along: isUpright ? tip.x : tip.y,
		arrowId: arrow.id,
		end,
		side: `${table.id} ${way}`,
	};
}

/** The markers at the ends of all relationships that stand on tables. */
function tableMarkers(
	scene: DrawingScene,
	lines: ReadonlyMap<string, Line>,
): readonly TableMarker[] {
	return scene.elements.flatMap((arrow) => {
		const route = isArrow(arrow) && lines.get(arrow.id)?.points;
		const now = route && joinedBy(scene, arrow);
		if (!now || route.length < 2 || !joinsTables(now)) return [];
		return ARROW_ENDS.map((end) => tableMarker(arrow, end, route, now[end]!));
	});
}

const markersMeet = (a: TableMarker, b: TableMarker, gap = 0) =>
	a.side === b.side && Math.abs(a.along - b.along) < roomForMarkers(a, b) + gap - 0.01;

/** Whether a route ends with its marker on another's. */
function meetsMarkers(
	scene: DrawingScene,
	arrow: SceneElement,
	route: Route,
	now: Joined,
	lines: Surroundings["lines"],
): boolean {
	const others = tableMarkers(scene, lines);
	return ARROW_ENDS.some((end) => {
		const marker = tableMarker(arrow, end, route, now[end]!);
		return others.some((other) => markersMeet(marker, other));
	});
}

/** End runs for one with no other way, longest first. Under 40 px a marker is drawn smaller. */
const SHORT_END_RUNS = [32, 28, 24, 21] as const;

/**
 * A way for a relationship too short for its ring where none has the usual end runs: one with
 * shorter runs, or folded in the gap between its tables. It crosses no more lines than `drawn`.
 */
function routeWithShortEnds(
	drawn: Route,
	ends: Ends,
	around: Surroundings,
	isClear: (points: Route) => boolean,
	gaps?: Lanes,
): Route | undefined {
	const crossed = crossings(lineOf(drawn), around.lines);
	return (
		routeCrossingFewer(drawn, [], ends, around, isClear, true, gaps, SHORT_END_RUNS) ??
		foldedRoute(
			ends,
			around,
			SHORT_END_RUNS.at(-1)!,
			(points) => crossings(lineOf(points), around.lines) <= crossed && isClear(points),
		)
	);
}

/** Takes a relationship with a ring at both ends the longer way when it is too short for them. */
function withRoomForRings(
	next: SceneElement,
	route: Route,
	now: Joined,
	before: Ends,
	after: Ends,
	around: Surroundings,
	ringed: ReadonlySet<ArrowEnd>,
): SceneElement {
	const isSelf = now.start?.id === now.end?.id;
	if (ringed.size === 0 || isSelf || !joinsTables(now) || isCurved(next)) return next;
	const drawn = routeOf(next);
	const isCrowded = crowdsMarks(drawn, avoidable(around.boxes, after), ringed, after);
	if (!isCrowded && !squeezesRings(drawn, ringed.size)) return next;
	const hasRoom = (points: Route) => hasRoomForRings(points, after, around, ringed);
	const longer = ringedRoute(route, before, after, around, hasRoom);
	return longer ? laidAlong(next, longer, now) : next;
}

function endsOf({ arrow, loose, now, was }: Following): {
	readonly after: Ends;
	readonly before: Ends;
} {
	const route = routeOf(arrow);
	const [first, last] = [route[0]!, route.at(-1)!];
	const moved = (point: CanvasPoint) => ({ x: point.x + loose.x, y: point.y + loose.y });
	return {
		after: [connectorEnd(now.start, moved(first)), connectorEnd(now.end, moved(last))],
		before: [connectorEnd(was.start, first), connectorEnd(was.end, last)],
	};
}

function followedArrow(
	following: Following,
	wasAround: Surroundings,
	around: Surroundings,
	ringed: ReadonlySet<ArrowEnd>,
): SceneElement {
	const { arrow, now } = following;
	const route = routeOf(arrow);
	const { after, before } = endsOf(following);
	const points = followedRoute(
		{ curved: isCurved(arrow), holdsRows: holdsRows(now), points: route },
		before,
		after,
		wasAround,
		around,
	);
	const next = laidAlong(arrow, points, now);
	return withRoomForRings(next, route, now, before, after, around, ringed);
}

export const joinsSequence = ({ end, start }: Joined) =>
	[start, end].every((shape) => shape && angleOf(shape) === 0 && isOnSequence(shape));

/** A participant's message to itself has its label beside it; any other holds its label. */
export function isSelfCall(scene: DrawingScene, arrow: SceneElement): boolean {
	const label = labelOf(scene, arrow.id);
	return label !== undefined && containerIdOf(label) === undefined;
}

const rightEdgeOf = (shape: SceneElement) => boxOf(shape).x + boxOf(shape).width;

export function isSelfLoop(arrow: SceneElement, { end, start }: Joined): boolean {
	if (!isRouted(arrow) || isCurved(arrow)) return false;
	const route = squaredOff(routeOf(arrow));
	const [first, last] = [route[0] ?? NOWHERE, route.at(-1) ?? NOWHERE];
	const leavesRightEdge = (shape: SceneElement | undefined, { x }: CanvasPoint) =>
		!shape ||
		(isOnSequence(shape) &&
			angleOf(shape) === 0 &&
			Math.abs(x - rightEdgeOf(shape)) <= LARGEST_GAP);
	return (
		leavesRightEdge(start, first) &&
		leavesRightEdge(end, last) &&
		isLoop(route, [connectorEnd(start, first), connectorEnd(end, last)])
	);
}

export function soleBarOfLoop(scene: DrawingScene, arrow: SceneElement): SceneElement | undefined {
	const joined = joinedBy(scene, arrow);
	const { end, start } = joined;
	return (start && end) || !isSelfLoop(arrow, joined) ? undefined : (start ?? end);
}

export function loopHeldBy(
	arrow: SceneElement,
	loop: SceneElement,
	was: SceneElement,
	now: SceneElement,
): SceneElement {
	const isFromStart = bindingOf(arrow, "start")?.elementId === now.id;
	const { height, y: top } = boxOf(now);
	const by = carriedBy(was, now, NOWHERE) ?? { x: rightEdgeOf(now) - rightEdgeOf(was), y: 0 };
	const route = squaredOff(routeOf(loop));
	const held = isFromStart ? 0 : route.length - 1;
	const row = route[held]!.y + by.y;
	const margin = Math.min(SIDE_MARGIN, height / 4);
	const isReached = row >= top && row <= top + height;
	const nearest = Math.min(Math.max(row, top + margin), top + height - margin);
	const down = by.y + (isReached ? 0 : nearest - row);
	return laidAlong(
		arrow,
		route.map(({ x, y }, index) => ({
			x: index === held ? rightEdgeOf(now) : x + by.x,
			y: y + down,
		})),
		isFromStart ? { end: undefined, start: now } : { end: now, start: undefined },
	);
}

export function isOnOneParticipant({ end, start }: Joined): boolean {
	const headerId = start && sequenceHeaderIdOf(start);
	return headerId !== undefined && end !== undefined && headerId === sequenceHeaderIdOf(end);
}

export function selfMessageSide(scene: DrawingScene, arrow: SceneElement): CanvasPoint | undefined {
	const joined = joinedBy(scene, arrow);
	const crossesOver = joined.start && joined.end && !isOnOneParticipant(joined);
	return !crossesOver && isSelfLoop(arrow, joined) ? loopSide(routeOf(arrow)) : undefined;
}

/** How far down each shape the arrows that stay join it, and where their loops come back. */
function fixedHeights(scene: DrawingScene, following: ReadonlySet<string>): Map<string, number[]> {
	const heights = new Map<string, number[]>();
	for (const arrow of scene.elements) {
		if (!isArrow(arrow) || following.has(arrow.id)) continue;
		const route = routeOf(arrow);
		const [first, last] = [route[0], route.at(-1)];
		if (!first || !last) continue;
		const [start, end] = [bindingOf(arrow, "start"), bindingOf(arrow, "end")];
		const isLoop = isSelfCall(scene, arrow);
		for (const [binding, places] of [
			[start, isLoop ? [first.y, last.y] : [first.y]],
			[end, isLoop ? [first.y, last.y] : [last.y]],
		] as const)
			if (binding)
				heights.set(binding.elementId, [...(heights.get(binding.elementId) ?? []), ...places]);
	}
	return heights;
}

/**
 * Adds the messages of a sequence diagram to `placed`, and gives back the arrows that are none.
 * `selfCallAnchors` gets where the label of each self-call belongs beside its loop.
 */
function placeMessages(
	scene: DrawingScene,
	arrows: readonly Following[],
	placed: Map<string, SceneElement>,
	selfCallAnchors: Map<string, LabelAnchor>,
): readonly Following[] {
	const messages = arrows.filter(
		({ arrow, now, was }) =>
			!isCurved(arrow) &&
			joinsSequence(now) &&
			(now.start?.id !== now.end?.id || was.start?.id === was.end?.id),
	);
	if (messages.length === 0) return arrows;
	const routes = messageRoutes(
		messages.map(({ arrow, now, was }) => {
			const route = squaredOff(routeOf(arrow));
			const [first, last] = [route[0] ?? NOWHERE, route.at(-1) ?? NOWHERE];
			return {
				after: [connectorEnd(now.start, first), connectorEnd(now.end, last)],
				before: [connectorEnd(was.start, first), connectorEnd(was.end, last)],
				isSelfCall: isSelfCall(scene, arrow) || now.start?.id === now.end?.id,
				route,
			};
		}),
		fixedHeights(scene, new Set(messages.map(({ arrow }) => arrow.id))),
	);
	const drawn = new Set<string>();
	for (const [index, { arrow, now }] of messages.entries()) {
		const route = routes[index];
		if (!route) continue;
		const next = laidAlong(arrow, route, now, route.length > 2 && isElbow(arrow));
		placed.set(arrow.id, next);
		drawn.add(arrow.id);
		const label = labelOf(scene, arrow.id);
		if (!label || !isSelfCall(scene, arrow)) continue;
		const [from, to] = [loopSide(routeOf(arrow)), loopSide(routeOf(next))];
		const carried = shifted(labelInPlace(arrow, label), { x: to.x - from.x, y: to.y - from.y });
		placed.set(label.id, carried);
		selfCallAnchors.set(arrow.id, labelAnchorAt(routeOf(next), to, boxOf(carried)));
	}
	return arrows.filter(({ arrow }) => !drawn.has(arrow.id));
}

/** Draws each arrow afresh and adds it to `placed`, clear of the arrows already there. */
function reroute(
	before: DrawingScene,
	after: DrawingScene,
	arrows: readonly Following[],
	placed: Map<string, SceneElement>,
): void {
	const [wereObstacles, obstacles] = [obstaclesOf(before), obstaclesOf(after)];
	const wereLines = linesOf(before.elements);
	const ringed = ringedEndsByArrow(before);
	const unplaced = new Set(arrows.map(({ arrow }) => arrow.id));
	const lines = linesOf(
		after.elements.flatMap((element) =>
			unplaced.has(element.id) ? [] : [placed.get(element.id) ?? element],
		),
	);
	const follow = (following: Following) => {
		const { arrow, now, was } = following;
		lines.delete(arrow.id);
		const next = followedArrow(
			following,
			{ boxes: withoutEnds(wereObstacles, was), lines: wereLines },
			{ boxes: withoutEnds(obstacles, now), lines },
			ringed.get(arrow.id) ?? NO_RINGS,
		);
		lines.set(arrow.id, lineOf(routeOf(next)));
		placed.set(arrow.id, next);
	};
	arrows.forEach(follow);
	// Each arrow was placed clear of the ones before it; draw again those that a later one runs along.
	for (const [index, following] of arrows.entries()) {
		const line = lines.get(following.arrow.id)!;
		if (arrows.slice(index + 1).some(({ arrow }) => sharesRun(line, lines.get(arrow.id)!)))
			follow(following);
	}
	const crowded = () =>
		newlyCrowdedRings(before, (id) => {
			const next = placed.get(id);
			return next && routeOf(next);
		});
	let crowdedNow = crowded();
	if (crowdedNow.size === 0) return;
	// A link sent off its rows can put its ring beside another link's, where its own rows are clear.
	for (const following of arrows) {
		const { arrow, now } = following;
		const drawn = placed.get(arrow.id)!;
		const isLoopOnTable = now.start?.id === now.end?.id;
		if (!crowdedNow.has(arrow.id) || isLoopOnTable || !joinsTables(now) || isCurved(drawn))
			continue;
		const ends = endsOf(following);
		const others = new Map(lines);
		others.delete(arrow.id);
		const around = { boxes: withoutEnds(obstacles, now), lines: others };
		const itsRings = ringed.get(arrow.id) ?? NO_RINGS;
		const ways = routesOnRows(routeOf(arrow), routeOf(drawn), ends.before, ends.after, around, [
			itsRings.has("start"),
			itsRings.has("end"),
		]);
		for (const points of ways) {
			if (!hasRoomForRings(points, ends.after, around, itsRings)) continue;
			placed.set(arrow.id, laidAlong(arrow, points, now));
			const crowdedThen = crowded();
			if (!crowdedThen.has(arrow.id)) {
				crowdedNow = crowdedThen;
				lines.set(arrow.id, lineOf(points));
				break;
			}
			placed.set(arrow.id, drawn);
		}
	}
}

/** A shape before and after an edit; one it added was nowhere, and one it deleted is nowhere now. */
interface MovableShape {
	readonly id: string;
	/** How far it went, or undefined when it was also resized, added or deleted. */
	readonly shift: CanvasPoint | undefined;
	readonly shape: ConnectorEnd | undefined;
	readonly was: ConnectorEnd | undefined;
}

function movableShapes(before: DrawingScene, after: DrawingScene): MovableShape[] {
	const old = new Map(obstaclesOf(before).map((shape) => [shape.id, shape]));
	const kept = obstaclesOf(after).map((shape): MovableShape => {
		const { id } = shape;
		const was = old.get(id);
		old.delete(id);
		const [from, to] = [elementById(before, id), elementById(after, id)];
		const shift = from === to ? NOWHERE : was && carriedBy(from, to, NOWHERE);
		return { id, shape, shift, was };
	});
	const deleted = [...old].map(([id, was]) => ({ id, shape: undefined, shift: undefined, was }));
	return [...kept, ...deleted];
}

/** An arrow's label that stands beside it, where Excalidraw would not place it itself. */
function looseLabelOf(scene: DrawingScene, arrowId: string): SceneElement | undefined {
	const label = labelOf(scene, arrowId);
	return label && containerIdOf(label) === undefined ? label : undefined;
}

const isSamePoint = (a: CanvasPoint | undefined, b: CanvasPoint) =>
	a !== undefined && Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01;

/** Whether a shape stands on an arrow's line or on the label beside it. */
const covers = (shape: ConnectorEnd, route: Route, label: Box | undefined) =>
	runsThrough(route, shape) || (label !== undefined && overlaps(label, shape));

/** Whether a shape stands on a ring or marker of a line that has a ring. */
const meetsRinged = (shape: ConnectorEnd, route: Route, ringed: ReadonlySet<ArrowEnd>) =>
	ringed.size > 0 && crowdsMarks(route, [shape], ringed, undefined, TOUCHING_MARKS);

const labelBoxAt = (label: SceneElement | undefined, place: CanvasPoint | undefined) =>
	label && place && { ...boxOf(label), ...place };

/** An arrow whose ends stayed on their shapes, where another shape was dragged onto or off it. */
interface DraggedOver {
	readonly arrow: SceneElement;
	readonly earlier: EarlierRoute | undefined;
	readonly ends: Ends;
	readonly isMet: boolean;
	readonly label: SceneElement | undefined;
	readonly now: Joined;
	readonly obstacles: readonly ConnectorEnd[];
	/** The ends with a ring, where it joins a table to itself. */
	readonly ringed: ReadonlySet<ArrowEnd>;
}

/** Only shapes that changed place against an arrow count, so an edit elsewhere never redraws it. */
function draggedOver(
	before: DrawingScene,
	after: DrawingScene,
	reshaped: ReadonlySet<string>,
	carriedArrows: ReadonlyMap<string, SceneElement>,
): readonly DraggedOver[] {
	const shapes = movableShapes(before, after);
	const dragged = shapes.filter(({ shift }) => !isSamePoint(shift, NOWHERE));
	if (dragged.length === 0) return [];
	const obstacles = shapes.flatMap(({ shape }) => shape ?? []);
	const ringedEnds = ringedEndsByArrow(before);
	return after.elements.flatMap((old): DraggedOver[] => {
		if (!isArrow(old) || reshaped.has(old.id) || !isSketchiMade(old) || !isRouted(old)) return [];
		const now = joinedBy(after, old);
		if (!now.start || !now.end || joinsSequence(now) || isHeld(after, old)) return [];
		const arrow = carriedArrows.get(old.id) ?? old;
		const shift = {
			x: numberOr(arrow["x"], 0) - numberOr(old["x"], 0),
			y: numberOr(arrow["y"], 0) - numberOr(old["y"], 0),
		};
		const passing = withoutEnds(
			arrow === old ? dragged : shapes.filter((shape) => !isSamePoint(shape.shift, shift)),
			now,
		);
		const route = routeOf(arrow);
		const oldLabel = looseLabelOf(after, old.id);
		const label = oldLabel && shifted(oldLabel, shift);
		const labelBox = label && boxOf(label);
		const isSelf = now.start.id === now.end.id && joinsTables(now) && !isCurved(arrow);
		const ringed = (isSelf ? ringedEnds.get(old.id) : undefined) ?? NO_RINGS;
		const isMet = passing.some(
			({ shape }) => shape && (covers(shape, route, labelBox) || meetsRinged(shape, route, ringed)),
		);
		const wasEarlier = routeBeforeDetour(old, oldLabel);
		const earlierBox = labelBoxAt(oldLabel, wasEarlier?.label);
		const wasInTheWay = passing.some(
			({ was }) =>
				was &&
				wasEarlier &&
				(covers(was, wasEarlier.points, earlierBox) || meetsRinged(was, wasEarlier.points, ringed)),
		);
		if (!isMet && !wasInTheWay) return [];
		const ends: Ends = [connectorEnd(now.start, NOWHERE), connectorEnd(now.end, NOWHERE)];
		return [
			{
				arrow,
				earlier: routeBeforeDetour(arrow, label),
				ends,
				isMet,
				label,
				now,
				obstacles: avoidable(withoutEnds(obstacles, now), ends),
				ringed,
			},
		];
	});
}

/** Puts an arrow and its label back where they were, once nothing stands there any more. */
function restored(
	{ arrow, earlier, label, now, obstacles, ringed }: DraggedOver,
	placed: Map<string, SceneElement>,
): boolean {
	const place = labelBoxAt(label, earlier?.label);
	const isStillMet = (shape: ConnectorEnd, { points }: EarlierRoute) =>
		covers(shape, points, place) || meetsRinged(shape, points, ringed);
	if (!earlier || obstacles.some((shape) => isStillMet(shape, earlier))) return false;
	placed.set(arrow.id, laidAlong(arrow, earlier.points, now, earlier.elbowed));
	if (label && earlier.label) {
		const { x, y } = boxOf(label);
		const back = { x: earlier.label.x - x, y: earlier.label.y - y };
		placed.set(label.id, shifted(unclearedLabel(arrow, label), back));
	}
	return true;
}

/** Sends arrows round what was put on them, and gives back what each had for it to return to. */
function placeDetours(
	after: DrawingScene,
	arrows: readonly DraggedOver[],
	placed: Map<string, SceneElement>,
): ReadonlyMap<string, EarlierRoute> {
	const left = new Map<string, EarlierRoute>();
	if (arrows.length === 0) return left;
	const lines = linesOf(after.elements.map((element) => placed.get(element.id) ?? element));
	for (const { arrow, earlier, ends, label, now, obstacles: boxes, ringed } of arrows) {
		const points = routeOf(arrow);
		const had = earlier ?? {
			elbowed: isElbow(arrow),
			points,
			...(label ? { label: boxOf(label) } : {}),
		};
		const others = new Map(lines);
		others.delete(arrow.id);
		const around = { boxes, lines: others };
		const clear = boxes.some((shape) => runsThrough(points, shape))
			? routeAround({ curved: isCurved(arrow), holdsRows: holdsRows(now), points }, ends, around)
			: points;
		const isCrowded = boxes.some((shape) => meetsRinged(shape, clear ?? points, ringed));
		const hasRoom = (next: Route) => !crowdsMarks(next, boxes, ringed, ends);
		const route = (isCrowded && ringedRoute(points, ends, ends, around, hasRoom)) || clear;
		if (route === points) left.set(arrow.id, had);
		if (!route || route === points) continue;
		const next = laidAlong(arrow, route, now);
		placed.set(arrow.id, next);
		lines.set(arrow.id, lineOf(routeOf(next)));
		left.set(arrow.id, had);
	}
	return left;
}

/**
 * Redraws a table's relationships to itself that a move brought among the rings of others, from
 * their own rows where a way from there is clear. Those among them before stay.
 */
function placeLoopsClearOfRings(
	before: DrawingScene,
	after: DrawingScene,
	placed: Map<string, SceneElement>,
): readonly string[] {
	const loops = after.elements.flatMap((old) => {
		if (!isArrow(old) || !isSketchiMade(old) || !isRouted(old) || isCurved(old)) return [];
		const now = joinedBy(after, old);
		const isOnTable = now.start?.id === now.end?.id && joinsTables(now);
		return isOnTable && !isHeld(after, old) ? [{ arrow: placed.get(old.id) ?? old, now }] : [];
	});
	const rings = loops.length > 0 ? ringsByArrow(before) : new Map<string, ArrowRings>();
	if (rings.size === 0) return [];
	const next = replaced(after, (element) => placed.get(element.id) ?? element);
	const [wereLines, lines] = [linesOf(before.elements), linesOf(next.elements)];
	const middlesNow = new Map(
		[...rings].flatMap(([id, { middlesOn }]) => {
			const line = lines.get(id);
			return line ? [[id, middlesOn(line.points)] as const] : [];
		}),
	);
	const isNewlyOn = (ringedId: string, lineId: string) => {
		const [line, was] = [lines.get(lineId)!, wereLines.get(lineId)];
		return (middlesNow.get(ringedId) ?? []).some(
			(ring, index) =>
				crowdsStroke(ring, line.points) &&
				!(was && crowdsStroke(rings.get(ringedId)!.middles[index]!, was.points)),
		);
	};
	return loops.flatMap(({ arrow, now }) => {
		const { id } = arrow;
		const others = [...lines.keys()].filter((other) => other !== id);
		if (!others.some((other) => isNewlyOn(other, id) || isNewlyOn(id, other))) return [];
		const ends: Ends = [connectorEnd(now.start, NOWHERE), connectorEnd(now.end, NOWHERE)];
		const around = {
			boxes: avoidable(withoutEnds(obstaclesOf(after), now), ends),
			lines: new Map([...lines].filter(([other]) => other !== id)),
		};
		const itsRings = rings.get(id);
		const isClear = clearAmongRings(
			ends,
			around,
			{
				ends: itsRings?.ends ?? NO_RINGS,
				middlesOn: itsRings?.middlesOn ?? (() => []),
				others: [...middlesNow].flatMap(([other, middles]) => (other === id ? [] : middles)),
			},
			otherLabelBoxes(next, arrow),
		);
		const isApart = (points: Route) =>
			isClear(points) && !others.some((other) => sharesRun(lineOf(points), lines.get(other)!));
		const points = routeOf(arrow);
		const route =
			ringedRoute(points, ends, ends, around, isApart) ?? routeOnFreePorts(ends, around, isClear);
		if (!route) return [];
		const drawn = laidAlong(arrow, route, now);
		placed.set(id, drawn);
		lines.set(id, lineOf(routeOf(drawn)));
		if (itsRings) middlesNow.set(id, itsRings.middlesOn(routeOf(drawn)));
		return [id];
	});
}

/** Whether an arrow is a relationship that may be drawn another way. */
const isLinkToPlace = (after: DrawingScene, arrow: SceneElement, now: Joined) =>
	isSketchiMade(arrow) &&
	isRouted(arrow) &&
	!isCurved(arrow) &&
	joinsTables(now) &&
	!isHeld(after, arrow);

interface PlacingLinks {
	readonly after: DrawingScene;
	/** The lines as drawn so far, by arrow. */
	readonly lines: Map<string, Line>;
	readonly placed: Map<string, SceneElement>;
	readonly rings: ReadonlyMap<string, ArrowRings>;
}

/** Draws one link by the way `wayFor` finds, clear of rings and of the labels in `labelled`. */
function placeLink(
	{ id, now }: { readonly id: string; readonly now: Joined },
	{ after, lines, placed, rings }: PlacingLinks,
	labelled: DrawingScene,
	wayFor: (
		drawn: Route,
		ends: Ends,
		around: Surroundings,
		isClear: (points: Route) => boolean,
		isClearOfMarks: (points: Route) => boolean,
	) => Route | undefined,
): boolean {
	const arrow = placed.get(id) ?? elementById(after, id)!;
	const ends: Ends = [connectorEnd(now.start, NOWHERE), connectorEnd(now.end, NOWHERE)];
	const around = {
		boxes: avoidable(withoutEnds(obstaclesOf(after), now), ends),
		lines: new Map([...lines].filter(([other]) => other !== id)),
	};
	const itsRings = rings.get(id);
	const others = [...rings].flatMap(([other, { middles, middlesOn }]) => {
		const line = lines.get(other);
		return other === id ? [] : line ? middlesOn(line.points) : middles;
	});
	const ringsAround = {
		ends: itsRings?.ends ?? NO_RINGS,
		middlesOn: itsRings?.middlesOn ?? (() => []),
		others,
	};
	const labels = otherLabelBoxes(labelled, arrow);
	const isClear = clearAmongRings(ends, around, ringsAround, labels);
	const isClearOfMarks = (points: Route) =>
		isClear(points) &&
		!crowdsLabels(points, ringsAround, labels) &&
		!meetsMarkers(after, arrow, points, now, around.lines);
	const route = wayFor(routeOf(arrow), ends, around, isClear, isClearOfMarks);
	if (!route) return false;
	const drawn = laidAlong(arrow, route, now);
	placed.set(id, drawn);
	lines.set(id, lineOf(routeOf(drawn)));
	return true;
}

/**
 * Redraws relationships that a move brought across each other where a clear way costs less: a loop
 * and another on its table, or a copy and another between the same tables. Those sent round a shape
 * give way first, as they go back later, and loops last. What one crosses gives way where it cannot,
 * and then whatever else stands beside it.
 * One beside a loop or a copy that a move left turning at its own marker is redrawn too.
 */
function placeLinksApart(
	before: DrawingScene,
	after: DrawingScene,
	redrawn: ReadonlySet<string>,
	sentRound: ReadonlyMap<string, EarlierRoute>,
	relabelled: ReadonlyMap<string, SceneElement>,
	placed: Map<string, SceneElement>,
): void {
	const joins = new Map(
		after.elements.filter(isArrow).map((arrow) => [arrow.id, joinedBy(after, arrow)] as const),
	);
	const links = after.elements.flatMap((old, index) => {
		const now = joins.get(old.id);
		if (!now || !redrawn.has(old.id) || !isLinkToPlace(after, old, now)) return [];
		const tables = new Set([now.start?.id, now.end?.id]);
		const isCopy = countSame(after, old, after.elements.slice(0, index)) > 0;
		const apartFrom = [...joins].flatMap(([id, { end, start }]) => {
			const others = new Set([start?.id, end?.id]);
			const isBetweenSame = new Set([...others, ...tables]).size === tables.size;
			const isLoopMet =
				others.size !== tables.size &&
				[...others].some((table) => table !== undefined && tables.has(table));
			const isApart = isLoopMet || (isCopy && isBetweenSame && others.size === tables.size);
			return isApart && id !== old.id ? [id] : [];
		});
		return [{ apartFrom, id: old.id, now }];
	});
	if (links.length === 0) return;
	const drawnNow = (element: SceneElement) => placed.get(element.id) ?? element;
	const next = replaced(after, drawnNow);
	const [wereLines, lines] = [linesOf(before.elements), linesOf(next.elements)];
	const isNewlyAcross = (id: string, other: string) => {
		const [line, was, wasOther] = [lines.get(id)!, wereLines.get(id), wereLines.get(other)];
		const crossedBefore = was && wasOther ? mostCrossed(was.points, [wasOther]) : 0;
		return mostCrossed(line.points, [lines.get(other)!]) > crossedBefore;
	};
	const turnOf = ({ id, now }: (typeof links)[number]) =>
		sentRound.has(id) ? 0 : now.start?.id === now.end?.id ? 2 : 1;
	const isMisplaced = ({ apartFrom, id }: (typeof links)[number]) => {
		const was = wereLines.get(id);
		const isNewlySquashed =
			turnsAtMarker(lines.get(id)!.points) && !(was && turnsAtMarker(was.points));
		return isNewlySquashed || apartFrom.some((other) => isNewlyAcross(id, other));
	};
	const misplaced = links.filter(isMisplaced).toSorted((a, b) => turnOf(a) - turnOf(b));
	const countNewlyAcross = ({ id }: (typeof links)[number]) =>
		[...lines.keys()].filter((other) => other !== id && isNewlyAcross(id, other)).length;
	const rings = ringsByArrow(before);
	const placing = { after, lines, placed, rings };
	const isNewlyOnRing = ({ id }: (typeof links)[number]) => {
		const [line, was] = [lines.get(id)!, wereLines.get(id)];
		return [...rings].some(([other, { middles, middlesOn }]) => {
			const ringed = lines.get(other);
			if (other === id || !ringed) return false;
			return middlesOn(ringed.points).some(
				(ring, index) =>
					crowdsStroke(ring, line.points) &&
					!(was && middles[index] && crowdsStroke(middles[index], was.points)),
			);
		});
	};
	if (
		misplaced.length === 0 &&
		links.every((link) => countNewlyAcross(link) === 0 && !isNewlyOnRing(link))
	)
		return;
	const placeOff = (
		link: (typeof links)[number],
		apartFrom: readonly string[],
		labelled: DrawingScene,
	) => {
		const offLines = apartFrom.map((other) => lines.get(other)!);
		return placeLink(link, placing, labelled, (drawn, ends, around, isClear, isClearOfMarks) => {
			const way = routeOffLines(drawn, offLines, ends, around, isClear);
			const crossed = (points: Route) => crossings(lineOf(points), around.lines);
			if (!way || !turnsAtMarker(drawn) || crossed(way) <= crossed(drawn)) return way;
			return routeWithShortEnds(drawn, ends, around, isClearOfMarks) ?? way;
		});
	};
	for (const link of misplaced) {
		const beside = links.filter(({ id }) => link.apartFrom.includes(id));
		const isAcross = ({ id }: (typeof links)[number]) => isNewlyAcross(link.id, id);
		const giveWay = (other: (typeof links)[number], labelled: DrawingScene) => {
			const apartFrom = new Set([...other.apartFrom, ...link.apartFrom, link.id]);
			apartFrom.delete(other.id);
			return placeOff(other, [...apartFrom], labelled);
		};
		const settle = (labelled: DrawingScene) => {
			const isPlaced = isMisplaced(link) && placeOff(link, link.apartFrom, labelled);
			const gaveWay = beside.filter((other) => isAcross(other) && giveWay(other, labelled));
			return isPlaced || gaveWay.length > 0;
		};
		const hasMoved = settle(next);
		// One that crosses nothing can still hold the only free side, by a longer way than it needs.
		if (!beside.some(isAcross)) continue;
		const gaveWay = beside
			.filter((other) => !isAcross(other))
			.filter((other) => giveWay(other, next));
		if (hasMoved || gaveWay.length > 0)
			settle(withLabelsOnArrows(replaced(after, drawnNow), relabelled));
	}
	const mostFirst = links
		.map((link) => ({ count: countNewlyAcross(link), link }))
		.toSorted((a, b) => b.count - a.count);
	for (const { link } of mostFirst) {
		const isOnRing = isNewlyOnRing(link);
		if (countNewlyAcross(link) === 0 && !isOnRing) continue;
		const labelled = withLabelsOnArrows(replaced(after, drawnNow), relabelled);
		placeLink(link, placing, labelled, (drawn, ends, around, isClear) =>
			routeCrossingFewer(
				drawn,
				link.apartFrom.map((other) => lines.get(other)!),
				ends,
				around,
				isClear,
				isOnRing,
			),
		);
	}
}

/**
 * Draws again the redrawn relationships that are too short for their rings in `finished`, or run
 * through another's label there and did not in `before`. Gives the relationships whose labels still
 * lie under a line and may be moved, or undefined where there was nothing to draw again.
 */
function placeLinksWithRoom(
	before: DrawingScene,
	after: DrawingScene,
	finished: DrawingScene,
	redrawn: ReadonlySet<string>,
	placed: Map<string, SceneElement>,
): readonly string[] | undefined {
	const links = finished.elements.flatMap((arrow) => {
		const now = isArrow(arrow) && joinedBy(after, arrow);
		if (!now || !joinsTables(now)) return [];
		const [label, was] = [labelOf(finished, arrow.id), labelOf(before, arrow.id)];
		return [
			{ arrow, box: label && boxOf(label), id: arrow.id, label, now, was: was && boxOf(was) },
		];
	});
	const [wereLines, lines] = [linesOf(before.elements), linesOf(finished.elements)];
	const labelsUnder = (id: string) => {
		const [line, wasLine] = [lines.get(id)!, wereLines.get(id)];
		return links.filter(
			({ box, id: other, was }) =>
				other !== id && box && crosses(line, box) && !(was && wasLine && crosses(wasLine, was)),
		);
	};
	const rings = ringsByArrow(before);
	const isTooShort = ({ id, now }: (typeof links)[number]) => {
		const count = rings.get(id)?.ends.size ?? 0;
		const isLoopOnTable = now.start?.id === now.end?.id;
		return count > 0 && !isLoopOnTable && !isLongEnoughForRings(lines.get(id)!.points, count);
	};
	const cramped = links.filter((link) => isTooShort(link) || labelsUnder(link.id).length > 0);
	const placing = { after, lines, placed, rings };
	const drawnAgain = cramped.filter(
		(link) =>
			redrawn.has(link.id) &&
			isLinkToPlace(after, link.arrow, link.now) &&
			placeLink(
				link,
				placing,
				finished,
				(drawn, ends, around, isClear, isClearOfMarks) =>
					routeCrossingFewer(drawn, [], ends, around, isClear, true) ??
					(isTooShort(link) ? routeWithShortEnds(drawn, ends, around, isClearOfMarks) : undefined),
			),
	);
	const underLines = links.flatMap(({ id }) => labelsUnder(id));
	if (drawnAgain.length === 0 && underLines.length === 0) return undefined;
	return underLines.flatMap(({ arrow, id, label }) =>
		label &&
		containerIdOf(label) === undefined &&
		!isHeld(finished, label) &&
		isPlacedForReader(arrow, label)
			? [id]
			: [],
	);
}

/** A route with its end, and what runs straight on from it, moved along the side it is on. */
function slidAlongSide(route: Route, end: ArrowEnd, by: number): Route {
	const points = end === "start" ? route : route.toReversed();
	const [tip, bend] = [points[0]!, points[1]!];
	const axis = Math.abs(bend.y - tip.y) > Math.abs(bend.x - tip.x) ? "x" : "y";
	const turn = points.findIndex((point) => Math.abs(point[axis] - tip[axis]) > 0.5);
	const slid = points.map((point, index) =>
		turn < 0 || index < turn ? { ...point, [axis]: point[axis] + by } : point,
	);
	return end === "start" ? slid : slid.toReversed();
}

/** The runs at both ends of a route, as far as they matter to the size of its markers. */
const endRuns = (route: Route) =>
	[route, route.toReversed()].map(([tip, bend]) =>
		Math.min(FULL_MARKER_RUN, Math.hypot(bend!.x - tip!.x, bend!.y - tip!.y)),
	);

const FARTHEST_SLIDE = 30;
/** Clear space between two markers moved apart, where the side has room for it. */
const MARKERS_APART = 2;
const SLIDES = Array.from({ length: FARTHEST_SLIDE }, (_, step) => [-step - 1, step + 1]).flat();

/**
 * Moves an end of a redrawn relationship along its table's side where a move left its marker on
 * another's, by as little as parts them. One that came to that side gives way first.
 */
function placeMarkersApart(
	before: DrawingScene,
	after: DrawingScene,
	finished: DrawingScene,
	redrawn: ReadonlySet<string>,
	placed: Map<string, SceneElement>,
): boolean {
	const lines = linesOf(finished.elements);
	const markers = tableMarkers(finished, lines);
	const meeting = markers.flatMap((a, index) =>
		markers.slice(index + 1).flatMap((b) => (markersMeet(a, b) ? [[a, b] as const] : [])),
	);
	if (meeting.length === 0) return false;
	const were = new Map(
		tableMarkers(before, linesOf(before.elements)).map((was) => [`${was.arrowId} ${was.end}`, was]),
	);
	const markerBefore = ({ arrowId, end }: TableMarker) => were.get(`${arrowId} ${end}`);
	const placing = { after, lines, placed, rings: ringsByArrow(before) };
	let hasMoved = false;
	for (const pair of meeting) {
		const [wasOne, wasOther] = pair.map(markerBefore);
		if (wasOne && wasOther && markersMeet(wasOne, wasOther)) continue;
		const cameFirst = pair.toSorted(
			(a, b) => Number(markerBefore(a)?.side === a.side) - Number(markerBefore(b)?.side === b.side),
		);
		hasMoved =
			cameFirst.some((marker) => slideMarker(marker, finished, redrawn, placing)) || hasMoved;
	}
	return hasMoved;
}

/** Moves one marker off those beside it, where its line then still runs clear. */
function slideMarker(
	{ arrowId, end }: TableMarker,
	finished: DrawingScene,
	redrawn: ReadonlySet<string>,
	placing: PlacingLinks,
): boolean {
	const arrow = elementById(finished, arrowId)!;
	const now = joinedBy(placing.after, arrow);
	if (!redrawn.has(arrowId) || !isLinkToPlace(placing.after, arrow, now)) return false;
	const others = tableMarkers(finished, placing.lines).filter(
		(other) => other.arrowId !== arrowId || other.end !== end,
	);
	return placeLink({ id: arrowId, now }, placing, finished, (drawn, ends, around, isClear) => {
		const crossed = crossings(lineOf(drawn), around.lines);
		const runsWere = endRuns(drawn);
		const stands = (points: Route, gap: number) => (at: ArrowEnd) => {
			const [marker, was] = [points, drawn].map((route) =>
				tableMarker(arrow, at, route, now[at]!),
			) as [TableMarker, TableMarker];
			const { height, width, x, y } = ends[at === "start" ? 0 : 1];
			const [from, size] = marker.side.includes(" y") ? [x, width] : [y, height];
			const isOnSide =
				marker.along >= from + TOUCHING_MARKS && marker.along <= from + size - TOUCHING_MARKS;
			// A straight line takes its other end along, which must not land on a marker there.
			const isMet = (other: TableMarker) =>
				at === end
					? markersMeet(marker, other, gap)
					: other.arrowId !== arrowId && markersMeet(marker, other) && !markersMeet(was, other);
			return isOnSide && !others.some(isMet);
		};
		const slid = SLIDES.map((by) => slidAlongSide(drawn, end, by)).filter(
			(points) =>
				!hasKink(points) &&
				endRuns(points).every((run, index) => run >= runsWere[index]! - 0.01) &&
				crossings(lineOf(points), around.lines) <= crossed,
		);
		const nearest = (gap: number) =>
			slid.find((points) => ARROW_ENDS.every(stands(points, gap)) && isClear(points));
		return nearest(MARKERS_APART) ?? nearest(0);
	});
}

/** Carries each label somebody put on a bar its own message joins along with that bar. */
function placeLabelsOnBars(
	scene: DrawingScene,
	arrows: readonly Following[],
	placed: Map<string, SceneElement>,
	selfCallAnchors: Map<string, LabelAnchor>,
): void {
	for (const { arrow, now, was } of arrows) {
		const [label, drawn] = [looseLabelOf(scene, arrow.id), placed.get(arrow.id)];
		if (!label || !drawn || !joinsSequence(now) || !isPutByHand(arrow, label)) continue;
		const shifts = ARROW_ENDS.flatMap((end) => {
			const bar = was[end];
			const isUnder = bar && isActivation(bar) && overlaps(boxOf(label), boxOf(bar));
			return (isUnder && carriedBy(bar, now[end], NOWHERE)) || [];
		});
		const shift = shifts.find((by) => !isSamePoint(by, NOWHERE)) ?? shifts[0];
		if (!shift) continue;
		const carried = shifted(label, shift);
		placed.set(label.id, carried);
		selfCallAnchors.set(arrow.id, labelAnchor(routeOf(drawn), boxOf(carried)));
	}
}

/** Moves arrows and their labels to where the shapes of `after` have gone since `before`. */
export function withArrowsFollowing(
	before: DrawingScene,
	after: DrawingScene,
	moved: ReadonlySet<string> = new Set(),
	delta: CanvasPoint = NOWHERE,
): DrawingScene {
	const placed = new Map<string, SceneElement>();
	const old = new Map<string, SceneElement>();
	const rerouted: Following[] = [];
	const reshaped = new Set<string>();
	for (const arrow of after.elements) {
		if (!isArrow(arrow)) continue;
		const [was, now] = [joinedBy(before, arrow), joinedBy(after, arrow)];
		const bar = soleBarOfLoop(before, arrow);
		const barNow = bar && elementById(after, bar.id);
		const barShift = barNow && carriedBy(bar, barNow, NOWHERE);
		if (barNow && !barShift) {
			old.set(arrow.id, arrow);
			placed.set(arrow.id, loopHeldBy(arrow, arrow, bar, barNow));
			continue;
		}
		const loose = barShift ?? (moved.has(arrow.id) ? delta : NOWHERE);
		const hasMoved = (from: SceneElement | undefined, to: SceneElement | undefined) =>
			from && to ? !isSameBox(from, to) : loose.x !== 0 || loose.y !== 0;
		if (!hasMoved(was.start, now.start) && !hasMoved(was.end, now.end)) continue;
		const following = { arrow, loose, now, was };
		const whole = carriedWhole(following);
		old.set(arrow.id, arrow);
		if (whole) placed.set(arrow.id, whole);
		else reshaped.add(arrow.id);
		if (whole) continue;
		if (isRouted(arrow)) rerouted.push(following);
		else placed.set(arrow.id, withEndsFollowing(arrow, was, now, loose));
	}
	const passedOver = draggedOver(before, after, reshaped, placed);
	const stillMet = passedOver.filter((arrow) => !restored(arrow, placed) && arrow.isMet);
	const selfCallAnchors = new Map<string, LabelAnchor>();
	const others = placeMessages(after, rerouted, placed, selfCallAnchors);
	if (others.length > 0) reroute(before, after, others, placed);
	placeLabelsOnBars(after, others, placed, selfCallAnchors);
	const detours = placeDetours(after, stillMet, placed);
	for (const id of placeLoopsClearOfRings(before, after, placed)) {
		if (!old.has(id)) old.set(id, elementById(after, id)!);
		reshaped.add(id);
	}
	for (const { arrow } of passedOver) {
		const isRedrawn = placed.has(arrow.id) && placed.get(arrow.id) !== arrow;
		if (!isRedrawn && !detours.has(arrow.id)) continue;
		old.set(arrow.id, elementById(after, arrow.id)!);
		reshaped.add(arrow.id);
	}
	const isUnplaced = (id: string) => !placed.has(labelOf(after, id)?.id ?? "");
	const relabelled = new Map([...old].filter(([id]) => isUnplaced(id)));
	placeLinksApart(before, after, reshaped, detours, relabelled, placed);
	const toClear = [...reshaped].filter((id) => isUnplaced(id) || selfCallAnchors.has(id));
	const finished = (underLines: readonly string[]) => {
		const next = replaced(after, (element) => placed.get(element.id) ?? element);
		const labelled = withLabelsOnArrows(next, relabelled);
		const marked = withEndMarksOnArrows(labelled, before, new Set(old.keys()));
		const underRings = old.size > 0 ? arrowsUnderRings(marked, before) : [];
		return withLabelsClear(
			marked,
			before,
			new Set([...toClear, ...underRings, ...underLines]),
			selfCallAnchors,
		);
	};
	const drawnOnce = finished([]);
	const underLines = placeLinksWithRoom(before, after, drawnOnce, reshaped, placed);
	const withRoom = underLines ? finished(underLines) : drawnOnce;
	const cleared = placeMarkersApart(before, after, withRoom, reshaped, placed)
		? finished(underLines ?? [])
		: withRoom;
	const isWhereItWas = ({ arrow, label }: DraggedOver) => {
		const now = looseLabelOf(cleared, arrow.id);
		return (
			elementById(cleared, arrow.id) === arrow &&
			(!label || !now || isSamePoint(boxOf(label), boxOf(now)))
		);
	};
	const kept = new Set(stillMet.filter(isWhereItWas).map(({ arrow }) => arrow.id));
	return replaced(cleared, (arrow) => {
		const earlier = kept.has(arrow.id) ? undefined : detours.get(arrow.id);
		return earlier ? withDetourFrom(arrow, looseLabelOf(cleared, arrow.id), earlier) : arrow;
	});
}

function heldBinding(
	binding: Binding,
	was: SceneElement,
	now: SceneElement,
	neighbour: CanvasPoint,
	point: CanvasPoint,
): Binding {
	const { fixedPoint } = binding;
	if (isFixedPoint(fixedPoint)) {
		const [from, to] = [boxOf(was), boxOf(now)];
		const held = (from.y + fixedPoint[1] * from.height - to.y) / to.height;
		return { ...binding, fixedPoint: [fixedPoint[0], held] };
	}
	const target = bindableShape(now);
	const focus = target && excalidrawFocusThrough(target, asPair(neighbour), asPair(point));
	return focus === undefined ? binding : { ...binding, focus };
}

function withoutOutset({ x, y }: CanvasPoint, { width, x: left }: Box): CanvasPoint {
	const side = [left, left + width].find((edge) => Math.abs(x - edge) < LARGEST_OUTSET);
	return { x: side ?? x, y };
}

export function withRoutesHeld(
	before: DrawingScene,
	after: DrawingScene,
	stretchedId: string,
): DrawingScene {
	const [was, now] = [elementById(before, stretchedId), elementById(after, stretchedId)];
	if (!was || !now) return after;
	return replaced(after, (arrow) => {
		const [start, end] = [bindingOf(arrow, "start"), bindingOf(arrow, "end")];
		if (![start, end].some((binding) => binding?.elementId === stretchedId)) return arrow;
		const route = routeOf(arrow);
		if (route.length < 2) return arrow;
		if (isRouted(arrow)) {
			const drawn = route.map((point, index) => {
				const binding = index === 0 ? start : index === route.length - 1 ? end : undefined;
				return isElbow(arrow) && binding?.elementId === stretchedId
					? withoutOutset(point, boxOf(now))
					: point;
			});
			const laid = laidAlong(arrow, drawn, joinedBy(after, arrow));
			return "customData" in arrow ? { ...laid, customData: arrow["customData"] } : laid;
		}
		return changed(arrow, {
			...(start?.elementId === stretchedId
				? { startBinding: heldBinding(start, was, now, route[1]!, route[0]!) }
				: {}),
			...(end?.elementId === stretchedId
				? { endBinding: heldBinding(end, was, now, route.at(-2)!, route.at(-1)!) }
				: {}),
		});
	});
}

/** Keeps `arrow` in its shapes' own lists, which Excalidraw reads to find what moves with them. */
export function withArrowListed(
	scene: DrawingScene,
	arrowId: string,
	shapeIds: ReadonlySet<string>,
): DrawingScene {
	return replaced(scene, (element) => {
		const bound = boundElementsOf(element);
		const isListed = bound.some(({ id }) => id === arrowId);
		if (isListed === shapeIds.has(element.id)) return element;
		return changed(element, {
			boundElements: isListed
				? bound.filter(({ id }) => id !== arrowId)
				: [...bound, { id: arrowId, type: "arrow" }],
		});
	});
}

/** Aims an arrow's bound ends at their shapes' middles, and keeps the bends between them. */
function aimedAtMiddles(arrow: SceneElement, { end, start }: Joined): SceneElement {
	const route = routeOf(arrow);
	const [first, last] = [route[0], route.at(-1)];
	if (!first || !last) return arrow;
	const [from, to] = [
		start ? middleOfBox(drawnBoxOf(start)) : first,
		end ? middleOfBox(drawnBoxOf(end)) : last,
	];
	const inner = route.slice(1, -1);
	const points = [from, ...inner, to];
	const aimed = (
		shape: SceneElement | undefined,
		old: Binding | undefined,
		neighbour: CanvasPoint,
		middle: CanvasPoint,
	) => {
		if (!shape) return { binding: null, point: middle };
		const target = bindableShape(shape);
		const hit =
			target && excalidrawOutlineHit(target, asPair(neighbour), asPair(middle), NEW_BINDING_GAP);
		const focus =
			(target && excalidrawFocusThrough(target, asPair(neighbour), asPair(middle))) ?? 0;
		const { id: elementId } = shape;
		return {
			binding: isHeldToPoint(old)
				? { ...old, elementId, fixedPoint: [0.5001, 0.5001] }
				: { ...old, elementId, focus, gap: NEW_BINDING_GAP },
			point: hit ? { x: hit[0], y: hit[1] } : middle,
		};
	};
	const [head, tail] = [
		aimed(start, bindingOf(arrow, "start"), points[1]!, from),
		aimed(end, bindingOf(arrow, "end"), points.at(-2)!, to),
	];
	return changed(arrow, {
		...routeFields([head.point, ...inner, tail.point]),
		endBinding: tail.binding,
		startBinding: head.binding,
	});
}

/** Draws an arrow afresh between two shapes. */
export function drawnBetween(
	scene: DrawingScene,
	arrow: SceneElement,
	joins: Joined,
): SceneElement {
	if (!isRouted(arrow)) return aimedAtMiddles(arrow, joins);
	const route = routeOf(arrow);
	const { end, start } = joins;
	const ends: Ends = [
		connectorEnd(start, route[0] ?? NOWHERE),
		connectorEnd(end, route.at(-1) ?? NOWHERE),
	];
	return laidAlong(
		arrow,
		routeBetween(isCurved(arrow), ends, surroundingsOf(scene, arrow, joins)),
		joins,
	);
}

/** Fits a copied arrow, drawn between `was`, to the shapes it joins now. */
export function redrawnCopy(
	scene: DrawingScene,
	copy: SceneElement,
	original: SceneElement,
	was: Joined,
	loose: CanvasPoint,
	rings: RingsAround,
): SceneElement {
	const now = joinedBy(scene, copy);
	const from = { ...copy, ...routeFields(routeOf(original)) };
	if (!isRouted(copy)) return withEndsFollowing(from, was, now, loose);
	const route = routeOf(original);
	const [first, last] = [route[0], route.at(-1)];
	if (!first || !last) return copy;
	const moved = (point: CanvasPoint) => ({ x: point.x + loose.x, y: point.y + loose.y });
	const before: Ends = [connectorEnd(was.start, first), connectorEnd(was.end, last)];
	const after: Ends = [connectorEnd(now.start, moved(first)), connectorEnd(now.end, moved(last))];
	const around = surroundingsOf(scene, copy, now);
	const points = reattachedRoute({ curved: isCurved(copy), points: route }, before, after, around);
	const next = laidAlong(copy, points, now);
	if (isSameRoute(points, route)) return next;
	const { ends } = rings;
	const drawn = withRoomForRings(next, route, now, before, after, around, ends);
	if (!joinsTables(now) || isCurved(copy)) return drawn;
	const isClear = clearAmongRings(after, around, rings, otherLabelBoxes(scene, copy));
	const offRings = () => {
		const isPutBack = copy.id === original.id;
		const onRows = isPutBack
			? routesOnRows(route, routeOf(drawn), before, after, around, [
					ends.has("start"),
					ends.has("end"),
				])
			: [];
		return onRows.find(isClear) ?? routeOnFreePorts(after, around, isClear);
	};
	const isAmong = isAmongRings(routeOf(drawn), rings, around.lines);
	const clearOfRings = isAmong ? offRings() : undefined;
	const apart = clearOfRings ?? routeOf(drawn);
	const siblings =
		countSame(scene, copy, scene.elements) > 0
			? linesBetweenSame(scene, copy, now, around.lines)
			: [];
	const isAcross = mostCrossed(apart, siblings) > 0;
	const isLoopOnTable = now.start?.id === now.end?.id;
	const isTooShort = ends.size > 0 && !isLoopOnTable && !isLongEnoughForRings(apart, ends.size);
	const offLines =
		(isAcross ? routeOffLines(apart, siblings, after, around, isClear, true) : undefined) ??
		(isTooShort || (isAcross && !isClear(apart))
			? routeCrossingFewer(apart, siblings, after, around, isClear, true)
			: undefined);
	const clear = offLines ?? clearOfRings;
	return clear ? laidAlong(copy, clear, now) : drawn;
}

/**
 * A copied relationship still too short for its ring, drawn through a gap between another's label
 * and line or with short end runs; undefined where it is long enough, was put back in place or
 * finds no such way.
 */
export function copyThroughGap(
	scene: DrawingScene,
	copy: SceneElement,
	original: SceneElement,
	rings: RingsAround,
): SceneElement | undefined {
	const now = joinedBy(scene, copy);
	const drawn = routeOf(copy);
	if (rings.ends.size === 0 || isLongEnoughForRings(drawn, rings.ends.size)) return undefined;
	if (!isRouted(copy) || isCurved(copy) || !joinsTables(now)) return undefined;
	if (now.start?.id === now.end?.id || isSameRoute(drawn, routeOf(original))) return undefined;
	const ends: Ends = [connectorEnd(now.start, NOWHERE), connectorEnd(now.end, NOWHERE)];
	const around = surroundingsOf(scene, copy, now);
	const labels = otherLabelBoxes(scene, copy);
	const isClear = clearAmongRings(ends, around, rings, labels);
	const isClearOfMarks = (points: Route) =>
		isClear(points) &&
		!crowdsLabels(points, rings, labels) &&
		!meetsMarkers(scene, copy, points, now, around.lines);
	const gaps = lanesBesideLabels(labels, around.lines);
	const route =
		routeCrossingFewer(drawn, [], ends, around, isClear, true, gaps) ??
		routeWithShortEnds(drawn, ends, around, isClearOfMarks, gaps);
	return route && laidAlong(copy, route, now);
}

const withRowGap = ({ height, width, x, y }: Box, gap: number): Box => ({
	x,
	y: y - gap,
	width,
	height: height + gap * 2,
});

const runBoxesOf = (route: Route): Box[] =>
	route
		.slice(1)
		.map((to, index) => boxOf({ id: "", type: "line", ...routeFields([route[index]!, to]) }));

/** How far down a participant each message between it and another joins it, on either side. */
const messageHeightsOn = (scene: DrawingScene, headerId: string): number[] =>
	scene.elements.filter(isArrow).flatMap((arrow) => {
		const { end, start } = joinedBy(scene, arrow);
		const [leaves, arrives] = [start, end].map(
			(shape) => shape !== undefined && sequenceHeaderIdOf(shape) === headerId,
		);
		if (leaves === arrives) return [];
		const joined = routeOf(arrow).at(leaves ? 0 : -1);
		return joined ? [joined.y] : [];
	});

/** The bars a participant's messages to itself leave from, or all its bars when none does. */
function selfCallBars(scene: DrawingScene, headerId: string): readonly SceneElement[] {
	const isOn = (shape: SceneElement | undefined) =>
		shape !== undefined && sequenceHeaderIdOf(shape) === headerId;
	const bars = scene.elements.filter((element) => isActivation(element) && isOn(element));
	const left = new Set(
		scene.elements.filter(isArrow).flatMap((arrow) => {
			const { end, start } = joinedBy(scene, arrow);
			return start && isOn(start) && isOn(end) ? [start.id] : [];
		}),
	);
	const used = bars.filter(({ id }) => left.has(id));
	return used.length > 0 ? used : bars;
}

export function selfCallCopy(
	scene: DrawingScene,
	copy: SceneElement,
	original: SceneElement,
	was: Joined,
) {
	const { end, start } = joinedBy(scene, copy);
	if (!was.start || !was.end || !start || !end) return undefined;
	const headerId = sequenceHeaderIdOf(start);
	if (headerId === undefined || headerId !== sequenceHeaderIdOf(end)) return undefined;
	if (!isRouted(copy) || isCurved(copy)) return undefined;
	const [loop] = messageRoutes(
		[
			{
				after: [connectorEnd(start, NOWHERE), connectorEnd(end, NOWHERE)],
				before: [connectorEnd(was.start, NOWHERE), connectorEnd(was.end, NOWHERE)],
				isSelfCall: true,
				route: squaredOff(routeOf(original)),
			},
		],
		new Map(),
	);
	const label = labelOf(scene, copy.id);
	const others = scene.elements.filter(({ id }) => id !== copy.id && id !== label?.id);
	if (!loop) return undefined;

	const corner = routeOf(copy)[1]!;
	const laidOn = (shape: SceneElement | undefined, route: Route) => {
		const arrow = laidAlong(copy, route, { end: shape, start: shape });
		const back = { x: corner.x - route[1]!.x, y: corner.y - route[1]!.y };
		return { arrow, asCopied: shifted(arrow, back) };
	};
	const lines = [...linesOf(others).values()];
	const isTwin = lines.some((line) => sharesRun(lineOf(loop), line));
	if (!isTwin && start.id !== end.id) return undefined;
	const [highest, lowest] = rowsWithin(connectorEnd(start, NOWHERE), loop);
	if (!isTwin && highest <= 0 && lowest >= 0) return { ...laidOn(start, loop), scene };

	const inTheWayOf = (shape: SceneElement) =>
		others.filter(
			(element) =>
				element.id !== shape.id &&
				(isText(element) || isObstacle(element) || isActivation(element)) &&
				(element.id === start.id ||
					![start, shape].some((held) => holds(drawnBoxOf(element), boxOf(held)))),
		);
	const runs = lines.flatMap(({ points }) =>
		runBoxesOf(points).map((box) => withRowGap(box, LINE_GAP)),
	);
	const placeOn = (shape: SceneElement) => {
		const box = connectorEnd(shape, NOWHERE);
		const route = loopOn(box, loop, 0);
		const aside = { x: route[1]!.x - corner.x, y: route[1]!.y - corner.y };
		const [highest, lowest] = rowsWithin(box, loop);
		return {
			blockers: [
				...runs,
				...inTheWayOf(shape).map((element) => withRowGap(drawnBoxOf(element), SHAPE_GAP)),
			],
			box,
			highest,
			lowest,
			parts: [
				boxOf({ ...copy, ...routeFields(route) }),
				...(label ? [boxOf(shifted(label, aside))] : []),
			],
			shape,
		};
	};
	type Place = ReturnType<typeof placeOn>;
	const messageHeights = messageHeightsOn(scene, headerId);
	const offMessages = (place: Place, gap: number): Place => {
		const { width, x } = place.parts[0]!;
		const rows = messageHeights.map((y) => withRowGap({ height: 0, width, x, y }, gap));
		return { ...place, blockers: [...place.blockers, ...rows] };
	};
	const lifeline = others.find(
		(element) =>
			rendererRoleOf(element) === "sequence-lifeline" && sequenceHeaderIdOf(element) === headerId,
	);
	const shapes =
		start.id === lifeline?.id
			? [start, ...selfCallBars(scene, headerId)]
			: [start, ...(lifeline ? [lifeline] : [])];
	const places = shapes.map(placeOn);
	const [loopBox, labelBox] = places[0]!.parts;
	const apart = Math.ceil(
		Math.max(loopBox!.height + LINE_GAP, (labelBox?.height ?? 0) + SHAPE_GAP),
	);
	for (const tried of [
		places.map((place) => offMessages(place, LINE_GAP)),
		places.map((place) => offMessages(place, SIDE_MARGIN)),
		places,
	])
		for (const place of tried) {
			const row = roomyRow(place, places, apart);
			if (row !== undefined) return { ...laidOn(place.shape, loopOn(place.box, loop, row)), scene };
		}
	const last = offMessages(placeOn(lifeline ?? start), LINE_GAP);
	const row = endlessRow(last);
	if (row === undefined) return undefined;
	const route = loopOn(last.box, loop, row);
	if (!lifeline || isLocked(lifeline)) return { ...laidOn(undefined, route), scene };
	const bottom = Math.max(...route.map(({ y }) => y));
	const grown = changed(lifeline, { height: bottom + LOOP_ROOM - boxOf(lifeline).y });
	const next = replaced(scene, (element) => (element.id === grown.id ? grown : element));
	return { ...laidOn(grown, route), scene: withRoutesHeld(scene, next, grown.id) };
}

/** The line colour most arrows of a drawing use, for the ones added to it. */
export function commonStroke(elements: readonly SceneElement[]): string {
	const counts = new Map<string, number>();
	for (const element of elements) {
		const color = stringOr(element["strokeColor"], "transparent");
		if (color !== "transparent") counts.set(color, (counts.get(color) ?? 0) + 1);
	}
	const [common] = [...counts].toSorted(([, a], [, b]) => b - a);
	return common?.[0] ?? SKETCHI_DIAGRAM_PALETTE.accent;
}
