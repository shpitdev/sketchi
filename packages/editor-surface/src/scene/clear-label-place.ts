import type { CanvasPoint } from "@sketchi/drawing";

import { besideRoute, nearestOnRoute, pointAlong, type Route } from "./connector-routes";
import { type Box, middleOfBox } from "./scene-elements";
import { entersOutline, type OutlinedBox } from "./shape-crossings";

const STEP = 4;
/** How far along its route a label may slide, which bounds the places tried on a long one. */
const REACH = 480;
const SIDESTEP = 8;
/** How much farther than usual from its line, or past its ends, a label may go when shapes crowd it. */
const FARTHEST_SIDESTEP = 160;
const CLEARANCE = 2;
const BREATHING_ROOM = 4;
const COVERING = 10_000;
const CROWDING = 40;
const SIDESTEP_COST = 2;
/** Away from its own line, a label this close to another connector reads as that one's. */
const BESIDE_ANOTHER = 10;
const MISREADING = 120;
/** From a label to a ring: half its stroke and 5 px of clear space. */
const RING_ROOM = 6;
/** Room beside a ring is worth a short move, but never covering something. */
const TIGHT = 40;

/** What a connector's label should not cover. */
export interface LabelSurroundings {
	readonly shapes: readonly OutlinedBox[];
	/** Those of the shapes that are rings to leave clear space beside. */
	readonly rings: readonly Box[];
	/** Lines to keep off; the label's own is the very route its place is looked for on. */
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

export function isTightTo(label: Box, ring: Box): boolean {
	const { x, y } = middleOfBox(ring);
	const across = Math.max(label.x - x, x - label.x - label.width, 0);
	const down = Math.max(label.y - y, y - label.y - label.height, 0);
	return Math.hypot(across, down) < ring.width / 2 + RING_ROOM;
}

const within = (area: Box, { rings, routes, shapes }: LabelSurroundings): LabelSurroundings => ({
	rings: rings.filter((ring) => overlaps(area, ring)),
	shapes: shapes.filter((shape) => entersOutline(area, shape)),
	routes: routes.filter((route) => crosses(route, area)),
});

const countWithin = (area: Box, around: LabelSurroundings) => {
	const { routes, shapes } = within(area, around);
	return shapes.length + routes.length;
};

export const isClear = (label: Box, around: LabelSurroundings) =>
	countWithin(grown(label, CLEARANCE), around) === 0;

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

interface Spot {
	/** How far past an end of the route it is. */
	readonly beyond: number;
	readonly point: CanvasPoint;
	readonly upright: boolean;
}

/** Places in line with a route past both its ends, for a label its shapes leave no room beside. */
const spotsBeyond = (route: Route): Spot[] =>
	[route, route.toReversed()].flatMap((from) => {
		const { point, toward, upright } = pointAlong(from, 0);
		return Array.from({ length: FARTHEST_SIDESTEP / SIDESTEP }, (_, index) => {
			const beyond = (index + 1) * SIDESTEP;
			const past = { x: point.x - toward.x * beyond, y: point.y - toward.y * beyond };
			return { beyond, point: past, upright };
		});
	});

/**
 * Where a label goes: where it is, or if it covers something there, the nearest place by its
 * route that covers the fewest. It keeps its distance from the line when it can. From there it is
 * nudged off a ring it is tight to, if that takes only a short move.
 */
export function clearLabelPlace(label: Box, route: Route, around: LabelSurroundings): CanvasPoint {
	const place = nearestPlace(label, route, { ...around, rings: [] });
	const placed = centredOn(place, label);
	return around.rings.some((ring) => isTightTo(placed, ring))
		? nearestPlace(placed, route, around)
		: place;
}

function nearestPlace(label: Box, route: Route, around: LabelSurroundings): CanvasPoint {
	const from = middleOfBox(label);
	const covered = countWithin(grown(label, CLEARANCE), around);
	const tightTo = (box: Box, rings: readonly Box[]) =>
		rings.filter((ring) => isTightTo(box, ring)).length;
	const tight = tightTo(label, around.rings);
	if (covered + tight === 0) return from;
	const { along: nearest, length, offset, upright: isBesideUpright } = nearestOnRoute(route, from);
	const besideRun = distancesNear(nearest, length).map((along): Spot => {
		const { point, upright } = pointAlong(route, along);
		return { beyond: 0, point, upright };
	});
	const spots = [...besideRun, ...spotsBeyond(route)];
	const kept = besideRun.flatMap(({ point, upright }) =>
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
	// Only a label that covers nothing is weighed against its crowding; any other has to move.
	const crowdedHere = covered > 0 ? 0 : countWithin(grown(label, BREATHING_ROOM), around);
	const cost = covered * COVERING + tight * TIGHT + crowdedHere * CROWDING;
	let best = { cost, place: from };
	const isBesideAnother = (box: Box) =>
		near.routes.some((other) => other !== route && crosses(other, grown(box, BESIDE_ANOTHER)));
	const consider = (place: CanvasPoint, sidestepCost: number) => {
		const leastCost = Math.hypot(place.x - from.x, place.y - from.y) + sidestepCost;
		if (leastCost >= best.cost) return;
		const box = centredOn(place, label);
		const crowding = within(grown(box, BREATHING_ROOM), near);
		const covering = countWithin(grown(box, CLEARANCE), crowding);
		const crowded = crowding.shapes.length + crowding.routes.length - covering;
		const cost =
			leastCost +
			covering * COVERING +
			crowded * CROWDING +
			tightTo(box, near.rings) * TIGHT +
			(sidestepCost > 0 && isBesideAnother(box) ? MISREADING : 0);
		if (cost < best.cost) best = { cost, place };
	};
	for (const place of kept) consider(place, 0);
	for (let sidestep = 0; sidestep <= FARTHEST_SIDESTEP; sidestep += SIDESTEP) {
		const sidestepCost = sidestep * SIDESTEP_COST;
		if (best.cost <= sidestepCost) break;
		for (const { beyond, point, upright } of spots) {
			const cost = sidestepCost + beyond * SIDESTEP_COST;
			const beside = besideRoute(point, upright, label, sidestep);
			consider(beside, cost);
			consider({ x: 2 * point.x - beside.x, y: 2 * point.y - beside.y }, cost);
		}
	}
	return best.place;
}
