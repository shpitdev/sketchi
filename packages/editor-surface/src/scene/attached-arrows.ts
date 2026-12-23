import {
	CANVAS_CROSSABLE_RENDERER_ROLES,
	type CanvasPoint,
	SKETCHI_DIAGRAM_PALETTE,
} from "@sketchi/drawing";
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

import { clearLabelPlace, coveredBy, type LabelSurroundings } from "./clear-label-place";
import {
	type ConnectorEnd,
	type Ends,
	followedRoute,
	labelOnRoute,
	reattachedRoute,
	type Route,
	routeBetween,
	sharesRun,
	type Surroundings,
} from "./connector-routes";
import {
	type ArrowEnd,
	type Binding,
	bindingOf,
	boundElementsOf,
	boxOf,
	changed,
	composedShapeOf,
	containerIdOf,
	drawnBoxOf,
	type DrawingScene,
	elementById,
	angleOf,
	isArrow,
	isContainer,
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
	shifted,
	stringOr,
} from "./scene-elements";

const SETTLE_PASSES = 8;
const LARGEST_GAP = 20;
const NEW_BINDING_GAP = 1;
const NOWHERE: CanvasPoint = { x: 0, y: 0 };
const NONE: ReadonlySet<string> = new Set();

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

/** Shapes that connectors and their labels go around; a lifeline or a group's frame is not one. */
const isObstacle = (element: SceneElement) =>
	isContainer(element) &&
	!CANVAS_CROSSABLE_RENDERER_ROLES.some((role) => role === rendererRoleOf(element));

/** The arrows that ran along part of this one, such as an org chart's branches from one manager. */
function siblingsOf(scene: DrawingScene, arrow: SceneElement): ReadonlySet<string> {
	const route = routeOf(arrow);
	return new Set(
		scene.elements.flatMap((other) =>
			isArrow(other) && other.id !== arrow.id && sharesRun(route, routeOf(other)) ? [other.id] : [],
		),
	);
}

function surroundingsOf(
	scene: DrawingScene,
	arrow: SceneElement,
	ends: Joined,
	siblings: ReadonlySet<string> = NONE,
): Surroundings {
	const others = scene.elements.filter((element) => isArrow(element) && element.id !== arrow.id);
	return {
		boxes: scene.elements
			.filter(
				(element) =>
					isObstacle(element) && element.id !== ends.start?.id && element.id !== ends.end?.id,
			)
			.map(drawnBoxOf),
		routes: others.filter(({ id }) => !siblings.has(id)).map(routeOf),
		siblings: others.filter(({ id }) => siblings.has(id)).map(routeOf),
	};
}

function mergedBinding(old: Binding | undefined, next: object | null): object | null {
	if (!next || !old) return next;
	if (!isHeldToPoint(old)) return { ...old, ...next };
	return "fixedPoint" in next ? { ...old, fixedPoint: next.fixedPoint } : old;
}

/** Lays a square or curved arrow along `route`, with the bindings Excalidraw keeps it by. */
function laidAlong(arrow: SceneElement, route: Route, { end, start }: Joined): SceneElement {
	const bound = boundRoute({
		curved: isCurved(arrow),
		elbowed: isElbow(arrow),
		endId: end?.id,
		endShape: end,
		points: route,
		startId: start?.id,
		startShape: start,
	});
	const placed = routeFields(bound.points.map(([x, y]) => ({ x, y })));
	return changed(arrow, {
		...placed,
		elbowed: bound.elbowed,
		endBinding: mergedBinding(bindingOf(arrow, "end"), bound.endBinding),
		roundness: isCurved(arrow) ? arrow["roundness"] : bound.roundness,
		startBinding: mergedBinding(bindingOf(arrow, "start"), bound.startBinding),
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

/** Moves only the ends of an arrow a person drew, and keeps every bend between them. */
function withEndsFollowing(
	arrow: SceneElement,
	was: Joined,
	now: Joined,
	loose: CanvasPoint,
): SceneElement {
	const before = routeOf(arrow);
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

function followedArrow(
	before: DrawingScene,
	after: DrawingScene,
	arrow: SceneElement,
	was: Joined,
	now: Joined,
	loose: CanvasPoint,
): SceneElement {
	const route = routeOf(arrow);
	const [first, last] = [route[0], route.at(-1)];
	if (!first || !last || route.length < 2) return shifted(arrow, loose);
	const [start, end] = [carriedBy(was.start, now.start, loose), carriedBy(was.end, now.end, loose)];
	if (start && end && start.x === end.x && start.y === end.y) return shifted(arrow, start);
	if (!isRouted(arrow)) return withEndsFollowing(arrow, was, now, loose);
	const moved = (point: CanvasPoint) => ({ x: point.x + loose.x, y: point.y + loose.y });
	const siblings = siblingsOf(before, arrow);
	const points = followedRoute(
		{ curved: isCurved(arrow), points: route },
		[connectorEnd(was.start, first), connectorEnd(was.end, last)],
		[connectorEnd(now.start, moved(first)), connectorEnd(now.end, moved(last))],
		surroundingsOf(before, arrow, was, siblings),
		surroundingsOf(after, arrow, now, siblings),
	);
	return laidAlong(arrow, points, now);
}

/** The point Excalidraw centres an arrow's own label on. */
function labelAnchor(route: Route): CanvasPoint {
	const middle = Math.floor(route.length / 2);
	if (route.length % 2 === 1) return route[middle]!;
	const [from, to] = [route[middle - 1], route[middle]];
	return from && to ? { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 } : NOWHERE;
}

/** Places each label of a changed arrow as it sat on the arrow before. */
export function withLabelsOnArrows(
	scene: DrawingScene,
	before: ReadonlyMap<string, SceneElement>,
): DrawingScene {
	if (before.size === 0) return scene;
	const labels = new Map(
		[...before].flatMap(([id, arrow]) => {
			const label = labelOf(scene, id);
			return label ? [[label.id, arrow] as const] : [];
		}),
	);
	return replaced(scene, (label) => {
		const old = labels.get(label.id);
		const arrow = old && elementById(scene, old.id);
		if (!old || !arrow) return label;
		const [was, now] = [routeOf(old), routeOf(arrow)];
		if (was.length < 2 || now.length < 2) return label;
		if (containerIdOf(label) !== undefined) {
			const [from, to] = [labelAnchor(was), labelAnchor(now)];
			return shifted(label, { x: to.x - from.x, y: to.y - from.y });
		}
		const box = boxOf(label);
		const middle = middleOfBox(box);
		const place = labelOnRoute(was, now, middle, box.width);
		return shifted(label, { x: place.x - middle.x, y: place.y - middle.y });
	});
}

/** The shapes, words and lines a connector's label should not cover, leaving out `unplaced` labels. */
function aroundLabel(
	scene: DrawingScene,
	label: SceneElement,
	unplaced: ReadonlySet<string>,
): LabelSurroundings {
	return {
		boxes: scene.elements
			.filter(
				(element) =>
					element.id !== label.id &&
					!unplaced.has(element.id) &&
					(isText(element) || isObstacle(element)),
			)
			.map(drawnBoxOf),
		routes: scene.elements.filter(isArrow).map(routeOf),
	};
}

/** Slides the labels of these arrows off anything they did not already cover in `before`. */
export function withLabelsClear(
	scene: DrawingScene,
	before: DrawingScene,
	arrowIds: ReadonlySet<string>,
): DrawingScene {
	const unplaced = new Map(
		[...arrowIds].flatMap((id) => {
			const [label, arrow] = [labelOf(scene, id), elementById(scene, id)];
			return label && arrow && containerIdOf(label) === undefined
				? [[label.id, { arrow, label }] as const]
				: [];
		}),
	);
	let next = scene;
	for (const [id, { arrow, label }] of unplaced) {
		const old = elementById(before, id);
		if (!old) continue;
		const [box, middle] = [boxOf(label), middleOfBox(boxOf(label))];
		const place = clearLabelPlace(
			box,
			routeOf(arrow),
			coveredBy(boxOf(old), aroundLabel(before, old, NONE)),
			aroundLabel(next, label, new Set(unplaced.keys())),
		);
		unplaced.delete(id);
		const clear = shifted(label, { x: place.x - middle.x, y: place.y - middle.y });
		next = replaced(next, (element) => (element.id === id ? clear : element));
	}
	return next;
}

/** Moves arrows and their labels to where the shapes of `after` have gone since `before`. */
export function withArrowsFollowing(
	before: DrawingScene,
	after: DrawingScene,
	moved: ReadonlySet<string> = new Set(),
	delta: CanvasPoint = NOWHERE,
): DrawingScene {
	const following = after.elements.filter((arrow) => {
		if (!isArrow(arrow)) return false;
		const [was, now] = [joinedBy(before, arrow), joinedBy(after, arrow)];
		const isLoose = moved.has(arrow.id) && (delta.x !== 0 || delta.y !== 0);
		const hasMoved = (from: SceneElement | undefined, to: SceneElement | undefined) =>
			from && to ? !isSameBox(from, to) : isLoose;
		return hasMoved(was.start, now.start) || hasMoved(was.end, now.end);
	});
	const unplaced = new Set(following.map(({ id }) => id));
	const placed = new Map<string, SceneElement>();
	const follow = (arrow: SceneElement) => {
		const elements = after.elements.flatMap(
			(element) => placed.get(element.id) ?? (unplaced.has(element.id) ? [] : [element]),
		);
		const loose = moved.has(arrow.id) ? delta : NOWHERE;
		const [was, now] = [joinedBy(before, arrow), joinedBy(after, arrow)];
		placed.set(arrow.id, followedArrow(before, { ...after, elements }, arrow, was, now, loose));
	};
	// The first pass places each arrow clear of the ones before it, the second of them all.
	following.forEach(follow);
	if (following.length > 1) following.forEach(follow);
	const next = replaced(after, (element) => placed.get(element.id) ?? element);
	const old = new Map(
		following.flatMap((arrow) =>
			placed.get(arrow.id) === arrow ? [] : [[arrow.id, arrow] as const],
		),
	);
	return withLabelsClear(withLabelsOnArrows(next, old), before, unplaced);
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
): SceneElement {
	const now = joinedBy(scene, copy);
	const from = { ...copy, ...routeFields(routeOf(original)) };
	if (!isRouted(copy)) return withEndsFollowing(from, was, now, loose);
	const route = routeOf(original);
	const [first, last] = [route[0], route.at(-1)];
	if (!first || !last) return copy;
	const moved = (point: CanvasPoint) => ({ x: point.x + loose.x, y: point.y + loose.y });
	return laidAlong(
		copy,
		reattachedRoute(
			{ curved: isCurved(copy), points: route },
			[connectorEnd(was.start, first), connectorEnd(was.end, last)],
			[connectorEnd(now.start, moved(first)), connectorEnd(now.end, moved(last))],
			surroundingsOf(scene, copy, now),
		),
		now,
	);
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
