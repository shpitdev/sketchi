import type { CanvasPoint } from "@sketchi/drawing";
import { Option, Schema } from "effect";

import {
	anchoredOnRoute,
	besideRoute,
	type LabelAnchor,
	labelAnchor,
	LOOP_LABEL_GAP,
	nearestOnRoute,
	pointAlong,
	type Route,
	squaredOff,
} from "./connector-routes";
import { isLoop, loopSide } from "./message-routes";
import { customFieldsOf } from "./route-detours";
import {
	boxOf,
	changed,
	customDataOf,
	type DrawingScene,
	isOnSequence,
	joinedShapes,
	middleOfBox,
	numberOr,
	routeOf,
	type SceneElement,
	shifted,
} from "./scene-elements";

const PLACE_KEY = "sketchiLabelPlace";
const SAME_PLACE = 0.5;

const Place = Schema.Struct({ x: Schema.Finite, y: Schema.Finite });

/** A label moved off what it would cover, with where it goes back to once there is room. */
const ClearedLabel = Schema.Struct({
	/** The label's middle from the arrow's own `x` and `y`, so it holds while both move together. */
	drawn: Place,
	insteadOf: Schema.Struct({
		along: Schema.Finite,
		fromEnd: Schema.Boolean,
		holdAcross: Schema.Finite,
		holdDown: Schema.Finite,
		offset: Place,
		upright: Schema.Boolean,
	}),
});

const readCleared = Schema.decodeUnknownOption(ClearedLabel);

const fromArrow = (arrow: SceneElement, { x, y }: CanvasPoint): CanvasPoint => ({
	x: x - numberOr(arrow["x"], 0),
	y: y - numberOr(arrow["y"], 0),
});

const isNear = (a: CanvasPoint, b: CanvasPoint) => Math.hypot(a.x - b.x, a.y - b.y) <= SAME_PLACE;

const clearedLabelOf = (arrow: SceneElement, label: SceneElement) => {
	const cleared = Option.getOrUndefined(readCleared(customDataOf(label, PLACE_KEY)));
	const isThere = cleared && isNear(cleared.drawn, fromArrow(arrow, middleOfBox(boxOf(label))));
	return isThere ? cleared : undefined;
};

/** Where a label belongs on its arrow: where it is, unless only an edit's clearing put it there. */
export const anchorOf = (arrow: SceneElement, label: SceneElement): LabelAnchor =>
	clearedLabelOf(arrow, label)?.insteadOf ?? labelAnchor(routeOf(arrow), boxOf(label));

const isLoopShaped = (route: Route): boolean => {
	const [first, last] = [route[0], route.at(-1)];
	if (!first || !last) return false;
	const endAt = (point: CanvasPoint) =>
		({ ...point, height: 0, id: "", outline: "rectangle", width: 0 }) as const;
	return isLoop(route, [endAt(first), endAt(last)]);
};

/** Whether a label is neither where clearing put it nor in a usual place beside its line or loop. */
export function isPutByHand(arrow: SceneElement, label: SceneElement): boolean {
	const [route, box] = [routeOf(arrow), boxOf(label)];
	const middle = middleOfBox(box);
	const { point, upright } = pointAlong(route, nearestOnRoute(route, middle).along);
	const side = isLoopShaped(squaredOff(route)) ? loopSide(route) : point;
	const besideLoop = { x: side.x + LOOP_LABEL_GAP + box.width / 2, y: side.y };
	const isAsUsual =
		isNear(middle, besideRoute(point, upright, box, 0)) || (upright && isNear(middle, besideLoop));
	return !isAsUsual && clearedLabelOf(arrow, label) === undefined;
}

/** Whether a label is where clearing put it, or as far from a run of its line as labels usually are. */
export function isPlacedForReader(arrow: SceneElement, label: SceneElement): boolean {
	if (!isPutByHand(arrow, label)) return true;
	const [route, box] = [routeOf(arrow), boxOf(label)];
	const middle = middleOfBox(box);
	return route.slice(1).some((to, index) => {
		const run = [route[index]!, to];
		const { point, upright } = pointAlong(run, nearestOnRoute(run, middle).along);
		const beside = besideRoute(point, upright, box, 0);
		const opposite = { x: 2 * point.x - beside.x, y: 2 * point.y - beside.y };
		return isNear(middle, beside) || isNear(middle, opposite);
	});
}

/**
 * Where a label belongs on its arrow's new route. One put by hand beside a sequence message keeps
 * its distance also where the line now turns the other way.
 */
export function anchorOnRoute(
	scene: DrawingScene,
	was: SceneElement,
	label: SceneElement,
	now: Route,
): LabelAnchor {
	const anchor = anchorOf(was, label);
	const joined = joinedShapes(scene, was);
	const isMessage = joined.length === 2 && joined.every(isOnSequence);
	if (!isMessage || !isPutByHand(was, label)) return anchor;
	const { upright } = pointAlong(anchor.fromEnd ? now.toReversed() : now, anchor.along);
	return { ...anchor, upright };
}

export function withoutAnchor(label: SceneElement): SceneElement {
	if (customDataOf(label, PLACE_KEY) === undefined) return label;
	const { [PLACE_KEY]: _, ...rest } = customFieldsOf(label);
	const { customData: __, ...plain } = label;
	return Object.keys(rest).length > 0
		? { ...label, customData: rest }
		: { ...plain, id: label.id, type: label.type };
}

/** Turns the words to the line when their label is on the other side of it than its anchor. */
function alignedAcross(arrow: SceneElement, label: SceneElement, anchor: LabelAnchor) {
	const { holdAcross } = labelAnchor(routeOf(arrow), boxOf(label));
	const isAcross = holdAcross !== 0.5 && holdAcross === 1 - anchor.holdAcross;
	const { textAlign } = label;
	if (!isAcross || (textAlign !== "left" && textAlign !== "right")) return label;
	return changed(label, { textAlign: textAlign === "left" ? "right" : "left" });
}

/** A label as it was before clearing moved it, apart from its place. */
export function unclearedLabel(arrow: SceneElement, label: SceneElement): SceneElement {
	const cleared = clearedLabelOf(arrow, label);
	return withoutAnchor(cleared ? alignedAcross(arrow, label, cleared.insteadOf) : label);
}

/** A label put back where it belongs on its arrow. */
export function labelInPlace(arrow: SceneElement, label: SceneElement): SceneElement {
	const cleared = clearedLabelOf(arrow, label);
	if (!cleared) return withoutAnchor(label);
	const box = boxOf(label);
	const middle = middleOfBox(box);
	const place = anchoredOnRoute(routeOf(arrow), cleared.insteadOf, box);
	const by = { x: place.x - middle.x, y: place.y - middle.y };
	return shifted(unclearedLabel(arrow, label), by);
}

/** Puts a label's middle at `place`, and keeps the anchor it goes back to when that is elsewhere. */
export function placedLabel(
	arrow: SceneElement,
	label: SceneElement,
	anchor: LabelAnchor,
	place: CanvasPoint,
): SceneElement {
	const box = boxOf(label);
	const middle = middleOfBox(box);
	const uncleared = unclearedLabel(arrow, label);
	const moved = shifted(uncleared, { x: place.x - middle.x, y: place.y - middle.y });
	if (isNear(place, anchoredOnRoute(routeOf(arrow), anchor, box))) return moved;
	return changed(alignedAcross(arrow, moved, anchor), {
		customData: {
			...customFieldsOf(moved),
			[PLACE_KEY]: { drawn: fromArrow(arrow, place), insteadOf: anchor },
		},
	});
}
