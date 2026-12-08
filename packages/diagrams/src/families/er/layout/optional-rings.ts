import { type ErCardinality } from "../document";
import { type Link } from "./relationship-ends";

export const RING_SIZE = 12;
/** A ring's center sits this far along its line from the table. */
const RING_DISTANCE = 32;

interface Point {
	readonly x: number;
	readonly y: number;
}

export interface RelationshipRoute {
	readonly edgeId: string;
	readonly points: readonly Point[];
}

export interface OptionalRing {
	readonly entity: string;
	readonly index: number;
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

function optional(cardinality: ErCardinality): boolean {
	return cardinality === "zero-or-one" || cardinality === "zero-or-many";
}

/** The ring an optional end draws on its line, past its bar or foot. */
function ringAt(
	route: RelationshipRoute,
	at: "start" | "end",
	entity: string,
	index: number,
	distance: number,
): OptionalRing {
	const points = route.points;
	const [tip, next] = at === "start" ? [points[0]!, points[1]] : [points.at(-1)!, points.at(-2)];
	const length = next ? Math.hypot(next.x - tip.x, next.y - tip.y) : 1;
	const [dx, dy] = next ? [(next.x - tip.x) / length, (next.y - tip.y) / length] : [1, 0];
	const center = { x: tip.x + dx * distance, y: tip.y + dy * distance };
	return {
		entity,
		index,
		x: center.x - RING_SIZE / 2,
		y: center.y - RING_SIZE / 2,
		width: RING_SIZE,
		height: RING_SIZE,
	};
}

export function placeOptionalRings(
	routes: readonly RelationshipRoute[],
	links: ReadonlyMap<string, Link>,
): OptionalRing[] {
	const rings: OptionalRing[] = [];
	const touches = (placed: OptionalRing) =>
		rings.some((other) => Math.hypot(other.x - placed.x, other.y - placed.y) < RING_SIZE + 2);
	for (const route of routes) {
		const link = links.get(route.edgeId)!;
		for (const [at, end] of [
			["start", link.parent],
			["end", link.child],
		] as const) {
			if (!optional(end.cardinality)) continue;
			// A ring that would touch a neighbor's moves further along its own first run.
			const [tip, next] =
				at === "start"
					? [route.points[0]!, route.points[1]!]
					: [route.points.at(-1)!, route.points.at(-2)!];
			const run = Math.hypot(next.x - tip.x, next.y - tip.y);
			let placed = ringAt(route, at, end.entity, rings.length, RING_DISTANCE);
			for (
				let distance = RING_DISTANCE + RING_SIZE + 2;
				touches(placed) && distance + RING_SIZE <= run;
				distance += RING_SIZE + 2
			)
				placed = ringAt(route, at, end.entity, rings.length, distance);
			rings.push(placed);
		}
	}
	return rings;
}
