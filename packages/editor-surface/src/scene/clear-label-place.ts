import type { CanvasPoint } from "@sketchi/drawing";

import { besideRoute, nearestOnRoute, pointAlong, type Route } from "./connector-routes";
import { type Box, middleOfBox } from "./scene-elements";

const STEP = 4;
/** How far along its route a label may slide, which bounds the places tried on a long one. */
const REACH = 480;
const SIDESTEP = 8;
/** How much farther than usual from its line a label may go when shapes stand close on both sides. */
const FARTHEST_SIDESTEP = 160;
const CLEARANCE = 2;
const BREATHING_ROOM = 4;
const COVERING = 10_000;
const CROWDING = 40;
const SIDESTEP_COST = 2;

/** What a connector's label should not cover. */
export interface LabelSurroundings {
	readonly boxes: readonly Box[];
	readonly routes: readonly Route[];
}

export const overlaps = (a: Box, b: Box) =>
	a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const grown = ({ height, width, x, y }: Box, by: number): Box => ({
	x: x - by,
	y: y - by,
	width: width + by * 2,
	height: height + by * 2,
});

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

const crosses = (route: Route, box: Box) =>
	route.slice(1).some((to, index) => passesThrough(route[index]!, to, box));

const within = (area: Box, { boxes, routes }: LabelSurroundings): LabelSurroundings => ({
	boxes: boxes.filter((box) => overlaps(area, box)),
	routes: routes.filter((route) => crosses(route, area)),
});

const countWithin = (area: Box, around: LabelSurroundings) => {
	const { boxes, routes } = within(area, around);
	return boxes.length + routes.length;
};

const centredOn = ({ x, y }: CanvasPoint, { height, width }: Box): Box => ({
	x: x - width / 2,
	y: y - height / 2,
	width,
	height,
});

/** The distances along a route to try a label at, with the one it is at now. */
function distancesNear(nearest: number, length: number): number[] {
	const first = Math.max(1, Math.ceil((nearest - REACH) / STEP));
	const distances = [nearest, length / 2];
	for (let along = first * STEP; along < Math.min(length, nearest + REACH); along += STEP)
		distances.push(along);
	return distances;
}

/**
 * Where a label goes: where it is, or if it covers something there, the nearest place by its
 * route that covers the fewest. It keeps its distance from the line when it can.
 */
export function clearLabelPlace(label: Box, route: Route, around: LabelSurroundings): CanvasPoint {
	const from = middleOfBox(label);
	const covered = countWithin(grown(label, CLEARANCE), around);
	if (covered === 0) return from;
	const { along: nearest, length, offset, upright: isBesideUpright } = nearestOnRoute(route, from);
	const spots = distancesNear(nearest, length).map((along) => pointAlong(route, along));
	const kept = spots.flatMap(({ point, upright }) =>
		upright === isBesideUpright ? [{ x: point.x + offset.x, y: point.y + offset.y }] : [],
	);
	const [across, down] = [
		[...spots.map(({ point }) => point.x), ...kept.map(({ x }) => x)],
		[...spots.map(({ point }) => point.y), ...kept.map(({ y }) => y)],
	];
	const [left, top] = [Math.min(...across), Math.min(...down)];
	const tried = {
		x: left,
		y: top,
		width: Math.max(...across) - left,
		height: Math.max(...down) - top,
	};
	const reach = FARTHEST_SIDESTEP + SIDESTEP + BREATHING_ROOM + Math.max(label.width, label.height);
	const near = within(grown(tried, reach), around);
	let best = { cost: covered * COVERING, place: from };
	const consider = (place: CanvasPoint, sidestepCost: number) => {
		const leastCost = Math.hypot(place.x - from.x, place.y - from.y) + sidestepCost;
		if (leastCost >= best.cost) return;
		const box = centredOn(place, label);
		const crowding = within(grown(box, BREATHING_ROOM), near);
		const covering = countWithin(grown(box, CLEARANCE), crowding);
		const crowded = crowding.boxes.length + crowding.routes.length - covering;
		const cost = leastCost + covering * COVERING + crowded * CROWDING;
		if (cost < best.cost) best = { cost, place };
	};
	for (const place of kept) consider(place, 0);
	for (let sidestep = 0; sidestep <= FARTHEST_SIDESTEP; sidestep += SIDESTEP) {
		const sidestepCost = sidestep * SIDESTEP_COST;
		if (best.cost <= sidestepCost) break;
		for (const { point, upright } of spots) {
			const beside = besideRoute(point, upright, label, sidestep);
			consider(beside, sidestepCost);
			consider({ x: 2 * point.x - beside.x, y: 2 * point.y - beside.y }, sidestepCost);
		}
	}
	return best.place;
}
