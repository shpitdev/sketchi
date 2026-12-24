import type { CanvasPoint } from "@sketchi/drawing";

import {
	clearLabelPlace,
	isClear,
	isTightTo,
	type LabelSurroundings,
	overlaps,
} from "./clear-label-place";
import {
	anchoredOnRoute,
	besideRoute,
	isOnRoute,
	type LabelAnchor,
	labelAnchor,
	pointAlong,
	type Route,
	routeLength,
} from "./connector-routes";
import { isRing } from "./end-marks";
import {
	anchorOnRoute,
	isPlacedForReader,
	isPutByHand,
	placedLabel,
	unclearedLabel,
	withoutAnchor,
} from "./label-places";
import { nativeLabelCenter } from "./native-arrow-labels";
import {
	angleOf,
	ARROW_ENDS,
	bindingOf,
	type Box,
	boxOf,
	composedShapeOf,
	containerIdOf,
	drawnBoxOf,
	type DrawingScene,
	elementById,
	isArrow,
	isHeld,
	isObstacle,
	isOnSequence,
	isText,
	labelOf,
	middleOfBox,
	replaced,
	routeOf,
	type SceneElement,
	shifted,
	unionOf,
} from "./scene-elements";
import { holds, type OutlinedBox } from "./shape-crossings";

const ARROWHEAD = { halfWidth: 9, length: 25, shareOfRun: 0.5 } as const;

const isSamePlace = (a: SceneElement, b: SceneElement) => a["x"] === b["x"] && a["y"] === b["y"];

/** How far a route was carried without changing its shape, or undefined when it was redrawn. */
function carriedRoute(was: Route, now: Route): CanvasPoint | undefined {
	const [from, to] = [was[0]!, now[0]!];
	const delta = { x: to.x - from.x, y: to.y - from.y };
	const isCarried =
		was.length === now.length &&
		was.every(
			({ x, y }, index) =>
				Math.abs(now[index]!.x - x - delta.x) < 0.01 &&
				Math.abs(now[index]!.y - y - delta.y) < 0.01,
		);
	return isCarried ? delta : undefined;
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
			const [from, to] = [nativeLabelCenter(old, label), nativeLabelCenter(arrow, label)];
			return shifted(label, { x: to.x - from.x, y: to.y - from.y });
		}
		const carried = carriedRoute(was, now);
		if (carried) return shifted(label, carried);
		const box = boxOf(label);
		const middle = middleOfBox(box);
		const place = anchoredOnRoute(now, anchorOnRoute(scene, old, label, now), box);
		const by = { x: place.x - middle.x, y: place.y - middle.y };
		return shifted(unclearedLabel(old, label), by);
	});
}

/** Where a label goes beside the middle of a route's longest run. */
function besideLongestRun(route: Route, label: Box): CanvasPoint {
	const runs = route.slice(1).map((to, index): Route => [route[index]!, to]);
	const longest = runs.reduce((a, b) => (routeLength(b) > routeLength(a) ? b : a));
	const { point, upright } = pointAlong(longest, routeLength(longest) / 2);
	return besideRoute(point, upright, label, 0);
}

/** The upright boxes that hold an arrow's heads as they are drawn. */
function arrowheadBoxes(arrow: SceneElement): OutlinedBox[] {
	const route = routeOf(arrow);
	return ARROW_ENDS.flatMap((end) => {
		if (typeof arrow[`${end}Arrowhead`] !== "string") return [];
		const [tip, next] = end === "start" ? [route[0], route[1]] : [route.at(-1), route.at(-2)];
		const run = tip && next ? Math.hypot(next.x - tip.x, next.y - tip.y) : 0;
		if (!tip || !next || run === 0) return [];
		const back = { x: (next.x - tip.x) / run, y: (next.y - tip.y) / run };
		const length = Math.min(ARROWHEAD.length, run * ARROWHEAD.shareOfRun);
		const corners = [-ARROWHEAD.halfWidth, ARROWHEAD.halfWidth].map((aside) => ({
			x: tip.x + back.x * length - back.y * aside,
			y: tip.y + back.y * length + back.x * aside,
		}));
		const box = unionOf([tip, ...corners].map((point) => ({ ...point, height: 0, width: 0 })));
		return box ? [{ ...box, outline: "rectangle" }] : [];
	});
}

function outlinedBoxOf(element: SceneElement): OutlinedBox {
	const isDrawnWhole = angleOf(element) === 0 && !composedShapeOf(element);
	const isPointedOrRound = element.type === "diamond" || element.type === "ellipse";
	const outline = isDrawnWhole && isPointedOrRound ? element.type : "rectangle";
	return { ...drawnBoxOf(element), outline };
}

const edgeOf = ({ height, width, x, y }: Box): Route => [
	{ x, y },
	{ x: x + width, y },
	{ x: x + width, y: y + height },
	{ x, y: y + height },
	{ x, y },
];

interface Coverable {
	readonly arrows: readonly SceneElement[];
	/** The shapes and words of a drawing by id. */
	readonly shapes: ReadonlyMap<string, OutlinedBox>;
	readonly heads: ReadonlyMap<string, readonly OutlinedBox[]>;
}

/** What one arrow's label should stay off. A panel its arrow is drawn on counts only by its edge. */
function surroundingsOf(
	{ arrows, heads, shapes }: Coverable,
	arrow: SceneElement,
	uncounted: ReadonlySet<string>,
	isOnLine: boolean,
	route: Route,
): LabelSurroundings {
	const ends = ARROW_ENDS.flatMap((end) => bindingOf(arrow, end)?.elementId ?? []);
	const endBoxes = ends.flatMap((id) => shapes.get(id) ?? []);
	const isPanel = (id: string, box: Box) =>
		!ends.includes(id) && endBoxes.some((end) => holds(box, end));
	const [covered, panels]: [OutlinedBox[], Route[]] = [[], []];
	for (const [id, box] of shapes) {
		if (uncounted.has(id)) continue;
		if (isPanel(id, box)) panels.push(edgeOf(box));
		else covered.push(box);
	}
	const met = isOnLine ? arrows.filter(({ id }) => id !== arrow.id) : arrows;
	return {
		rings: [],
		shapes: [...covered, ...met.flatMap(({ id }) => heads.get(id) ?? [])],
		routes: [...panels, ...met.map((other) => (other.id === arrow.id ? route : routeOf(other)))],
	};
}

/**
 * The arrows whose loose labels one of these rings is on now and was not on in `before`. A label
 * nobody put by hand counts also when the ring is only tight to it.
 */
export function arrowsUnderRings(
	scene: DrawingScene,
	before: DrawingScene,
	isCounted: (ringId: string) => boolean = () => true,
): readonly string[] {
	const rings = scene.elements.flatMap((ring) => {
		if (!isRing(ring) || !isCounted(ring.id)) return [];
		const old = elementById(before, ring.id);
		return old && isSamePlace(old, ring) ? [] : [{ now: boxOf(ring), was: old && boxOf(old) }];
	});
	if (rings.length === 0) return [];
	return scene.elements.filter(isArrow).flatMap((arrow) => {
		const { id } = arrow;
		const label = labelOf(scene, id);
		if (!label || containerIdOf(label) !== undefined || isHeld(scene, label)) return [];
		const old = elementById(before, label.id);
		const meets = rings.some(({ now }) => isTightTo(boxOf(label), now))
			? isPlacedForReader(arrow, label)
				? isTightTo
				: overlaps
			: undefined;
		if (!meets) return [];
		const isNewlyUnder = rings.some(
			({ now, was }) => meets(boxOf(label), now) && !(old && was && meets(boxOf(old), was)),
		);
		return isNewlyUnder ? [id] : [];
	});
}

const partsUnder = (scene: DrawingScene, label: SceneElement): string[] =>
	scene.elements.flatMap((part) =>
		isOnSequence(part) && overlaps(boxOf(label), boxOf(part)) ? [part.id] : [],
	);

/**
 * Moves the labels of these arrows off anything they cover. A label somebody centred on its own line
 * or put on a bar or lifeline in `before` stays on it. `selfCallAnchors` holds where the labels of
 * redrawn self-calls belong, by arrow; such a label leaves its place only for something other than
 * its own loop.
 */
export function withLabelsClear(
	scene: DrawingScene,
	before: DrawingScene,
	arrowIds: ReadonlySet<string>,
	selfCallAnchors: ReadonlyMap<string, LabelAnchor> = new Map(),
): DrawingScene {
	const labels = [...arrowIds].flatMap((id) => {
		const [label, arrow] = [labelOf(scene, id), elementById(scene, id)];
		return label && arrow && containerIdOf(label) === undefined && routeOf(arrow).length > 1
			? [{ arrow, label }]
			: [];
	});
	if (labels.length === 0) return scene;
	const arrows = scene.elements.filter(isArrow);
	const shapes = new Map(
		scene.elements
			.filter(
				(element) =>
					isText(element) || isObstacle(element) || isOnSequence(element) || isRing(element),
			)
			.map((element) => [element.id, outlinedBoxOf(element)]),
	);
	const rings = scene.elements.filter(isRing).map(boxOf);
	const heads = new Map(arrows.map((arrow) => [arrow.id, arrowheadBoxes(arrow)]));
	const cleared = new Map<string, SceneElement>();
	for (const { arrow, label } of labels) {
		const [old, was] = [elementById(before, label.id), elementById(before, arrow.id)];
		const isOnLine = Boolean(old && was && isOnRoute(routeOf(was), boxOf(old)));
		const route = routeOf(arrow);
		const coverable = { arrows, heads, shapes };
		const chosenParts = old && was && isPutByHand(was, old) ? partsUnder(before, old) : [];
		const uncounted = new Set([label.id, ...chosenParts]);
		const box = boxOf(label);
		const selfCallAnchor = selfCallAnchors.get(arrow.id);
		const staysPut =
			selfCallAnchor && isClear(box, surroundingsOf(coverable, arrow, uncounted, true, route));
		const place = staysPut
			? middleOfBox(box)
			: clearLabelPlace(box, route, {
					...surroundingsOf(coverable, arrow, uncounted, isOnLine, route),
					rings: !old || !was || isPlacedForReader(was, old) ? rings : [],
				});
		const anchor =
			selfCallAnchor ??
			(old && was ? anchorOnRoute(scene, was, old, route) : labelAnchor(route, box));
		const clear = placedLabel(arrow, label, anchor, place);
		shapes.set(label.id, outlinedBoxOf(clear));
		cleared.set(label.id, clear);
	}
	return replaced(scene, (element) => cleared.get(element.id) ?? element);
}

/**
 * Puts the labels of these copies beside the middle of their longest runs. One whose original's was
 * put by hand in `before` stays.
 */
export function withLabelsOnLongestRuns(
	scene: DrawingScene,
	before: DrawingScene,
	copyIds: readonly string[],
): DrawingScene {
	const places = new Map(
		copyIds.flatMap((id) => {
			const [arrow, label] = [elementById(scene, id)!, labelOf(scene, id)];
			const [was, old] = [elementById(before, id), label && elementById(before, label.id)];
			if (!label || !was || !old || containerIdOf(label) !== undefined) return [];
			if (!isPlacedForReader(was, old)) return [];
			return [[label.id, besideLongestRun(routeOf(arrow), boxOf(label))] as const];
		}),
	);
	if (places.size === 0) return scene;
	const moved = replaced(scene, (label) => {
		const place = places.get(label.id);
		if (!place) return label;
		const middle = middleOfBox(boxOf(label));
		return withoutAnchor(shifted(label, { x: place.x - middle.x, y: place.y - middle.y }));
	});
	return withLabelsClear(moved, moved, new Set(copyIds));
}
