import { type Layers, gapBetween } from "./row-order";
import { type End } from "./ports";
import { type Spacing } from "./placement-spacing";

/** A line's sideways run in a channel between two rows: from its verticals above to those below. */
export interface Jog {
	readonly ends: readonly End[];
	/** Verticals reaching the run from above and leaving it below. */
	readonly upper: readonly number[];
	readonly lower: readonly number[];
	readonly min: number;
	readonly max: number;
	track: number;
}

/** Crossings drawn when `a` runs on a track above `b`. */
function crossingsAbove(a: Jog, b: Jog): number {
	const within = (x: number, jog: Jog) => x > jog.min + 0.5 && x < jog.max - 0.5;
	// A vertical at the same place as another's would run along it: never let them meet.
	const along = (x: number, list: readonly number[]) => list.some((y) => Math.abs(x - y) < 0.5);
	let cost = 0;
	for (const x of b.upper) if (within(x, a)) cost += 1;
	for (const x of a.lower) if (within(x, b)) cost += 1;
	for (const x of a.lower) if (along(x, b.upper)) cost += 1000;
	return cost;
}

/**
 * Give each jog in a channel its track: in the order that crosses least
 * (each next the one whose run above all the rest crosses least), each
 * track below every overlapping one before it.
 */
export function assignTracks(jogs: Jog[], step: number): number {
	const remaining = [...jogs];
	const order: Jog[] = [];
	while (remaining.length > 0) {
		let best = 0;
		let bestCost = Infinity;
		for (const [index, jog] of remaining.entries()) {
			const cost = remaining.reduce(
				(sum, other) => (other === jog ? sum : sum + crossingsAbove(jog, other)),
				0,
			);
			if (cost < bestCost) [best, bestCost] = [index, cost];
		}
		order.push(remaining.splice(best, 1)[0]!);
	}
	const overlaps = (a: Jog, b: Jog) => a.min < b.max + step && b.min < a.max + step;
	let tracks = 0;
	for (const [index, jog] of order.entries()) {
		jog.track = Math.max(
			0,
			...order
				.slice(0, index)
				.filter((other) => overlaps(other, jog) || crossingsAbove(jog, other) >= 1000)
				.map((other) => other.track + 1),
		);
		tracks = Math.max(tracks, jog.track + 1);
	}
	return tracks;
}

/**
 * Stand each long relationship's corridors on the line of one of its ports
 * when the rows it passes leave room there, so it runs straight from that end.
 */
export function straightenCorridors(
	layers: Layers,
	room: ReadonlyMap<string, number>,
	rows: readonly (readonly number[])[],
	center: number[],
	ports: (link: number) => readonly number[],
	lanes: readonly { readonly link: number; readonly row: number; readonly x: number }[],
	spacing: Spacing,
): void {
	const position = new Map<number, number>();
	for (const items of rows) for (const [index, item] of items.entries()) position.set(item, index);
	const fits = (item: number, x: number) => {
		const items = rows[layers.row[item]!]!;
		const at = position.get(item)!;
		const [before, after] = [items[at - 1], items[at + 1]];
		const half = layers.width[item]! / 2;
		return (
			(before === undefined ||
				x - half >=
					center[before]! + layers.width[before]! / 2 + gapBetween(layers, room, before, item)) &&
			(after === undefined ||
				x + half <=
					center[after]! - layers.width[after]! / 2 - gapBetween(layers, room, item, after))
		);
	};
	for (const [link, chain] of layers.chains.entries()) {
		const corridors = chain.slice(1, -1);
		if (corridors.length === 0) continue;
		const target = ports(link).find((x) => corridors.every((item) => fits(item, x)));
		if (target !== undefined) for (const item of corridors) center[item] = target;
	}
	// A corridor near another line's port in the row above or below steps aside within its gap.
	for (const [link, chain] of layers.chains.entries())
		for (const item of chain.slice(1, -1)) {
			const row = layers.row[item]!;
			const near = (x: number) =>
				lanes.some(
					(lane) =>
						lane.link !== link &&
						(lane.row === row - 1 || lane.row === row + 1) &&
						Math.abs(lane.x - x) < spacing.lane,
				);
			if (!near(center[item]!)) continue;
			for (let shift = 4; shift <= 3 * spacing.port; shift += 4) {
				const x = [center[item]! + shift, center[item]! - shift].find(
					(candidate) => fits(item, candidate) && !near(candidate),
				);
				if (x === undefined) continue;
				center[item] = x;
				break;
			}
		}
}
