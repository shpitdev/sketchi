import type { CanvasPoint } from "@sketchi/drawing";

import { besideRoute, nearestOnRoute, pointAlong, type Route } from "./connector-routes";
import { type Box, middleOfBox, unionOf } from "./scene-elements";

const STEP = 8;
/** How far along its route a label may slide, which bounds the places tried on a long one. */
const REACH = 480;
const LINE_CLEARANCE = 2;

/** What a connector's label should not cover. */
export interface LabelSurroundings {
	readonly boxes: ReadonlyMap<string, Box>;
	readonly routes: readonly Route[];
}

export const overlaps = (a: Box, b: Box) =>
	a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Whether the line from `from` to `to` passes through a box. */
function passesThrough(from: CanvasPoint, to: CanvasPoint, box: Box): boolean {
	let [enter, leave] = [0, 1];
	for (const [start, along, low, size] of [
		[from.x, to.x - from.x, box.x, box.width],
		[from.y, to.y - from.y, box.y, box.height],
	] as const) {
		if (Math.abs(along) < 0.01) {
			if (start <= low || start >= low + size) return false;
			continue;
		}
		const [a, b] = [(low - start) / along, (low + size - start) / along];
		enter = Math.max(enter, Math.min(a, b));
		leave = Math.min(leave, Math.max(a, b));
	}
	return enter < leave;
}

/** How many things a label covers or touches. */
export function coveredBy(label: Box, { boxes, routes }: LabelSurroundings): number {
	const nearLine = {
		x: label.x - LINE_CLEARANCE,
		y: label.y - LINE_CLEARANCE,
		width: label.width + LINE_CLEARANCE * 2,
		height: label.height + LINE_CLEARANCE * 2,
	};
	return (
		[...boxes.values()].filter((box) => overlaps(label, box)).length +
		routes.filter((route) =>
			route.slice(1).some((to, index) => passesThrough(route[index]!, to, nearLine)),
		).length
	);
}

const centredOn = ({ x, y }: CanvasPoint, { height, width }: Box): Box => ({
	x: x - width / 2,
	y: y - height / 2,
	width,
	height,
});

/** The part of the surroundings that a label can touch from any of these places. */
function nearPlaces(
	places: readonly CanvasPoint[],
	label: Box,
	{ boxes, routes }: LabelSurroundings,
): LabelSurroundings {
	const all = unionOf(places.map((place) => centredOn(place, label)))!;
	const area = {
		x: all.x - LINE_CLEARANCE,
		y: all.y - LINE_CLEARANCE,
		width: all.width + LINE_CLEARANCE * 2,
		height: all.height + LINE_CLEARANCE * 2,
	};
	return {
		boxes: new Map([...boxes].filter(([, box]) => overlaps(area, box))),
		routes: routes.filter((route) =>
			route.slice(1).some((to, index) => passesThrough(route[index]!, to, area)),
		),
	};
}

/**
 * Where a label goes: where it is, unless it covers more things there than it did before, and then
 * the nearest place along its route that covers the fewest.
 */
export function clearLabelPlace(
	label: Box,
	route: Route,
	coveredBefore: () => number,
	around: LabelSurroundings,
): CanvasPoint {
	const from = middleOfBox(label);
	const covers = coveredBy(label, around);
	if (covers === 0 || covers <= coveredBefore()) return from;
	const { along: nearest, length } = nearestOnRoute(route, from);
	const first = Math.max(1, Math.ceil((nearest - REACH) / STEP));
	const places: CanvasPoint[] = [];
	for (let along = first * STEP; along < Math.min(length, nearest + REACH); along += STEP) {
		const { point, upright } = pointAlong(route, along);
		const beside = besideRoute(point, upright, label.width);
		places.push(beside, { x: 2 * point.x - beside.x, y: 2 * point.y - beside.y });
	}
	if (places.length === 0) return from;
	const near = nearPlaces(places, label, around);
	let best = { away: 0, covers, place: from };
	for (const place of places) {
		const next = {
			away: Math.hypot(place.x - from.x, place.y - from.y),
			covers: coveredBy(centredOn(place, label), near),
			place,
		};
		if (next.covers < best.covers || (next.covers === best.covers && next.away < best.away))
			best = next;
	}
	return best.place;
}
