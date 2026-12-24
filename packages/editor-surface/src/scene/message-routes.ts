import type { CanvasPoint } from "@sketchi/drawing";

import type { ConnectorEnd, Ends, Route } from "./connector-routes";
import type { Box } from "./scene-elements";

/** A sequence diagram's message, with the lifelines or bars it joins before and after an edit. */
export interface FollowingMessage {
	readonly after: Ends;
	readonly before: Ends;
	/** A participant's message to itself, drawn as a loop with its label beside it. */
	readonly isSelfCall: boolean;
	readonly route: Route;
}

const LEAST_RUN = 14;
const LEAST_APART = 24;
const LOOP_REACH = 24;
const LEAST_LOOP = 8;
const SMALL_BAR = 32;
export const SIDE_MARGIN = 4;

type Pair = readonly [source: number, target: number];

const rightOf = ({ width, x }: ConnectorEnd) => x + width;
const rightmost = ([source, target]: Ends) => Math.max(rightOf(source), rightOf(target));

/** Where a line between the sides that face each other starts and ends, if there is room for one. */
function facingSides([source, target]: Ends): Pair | undefined {
	if (rightOf(source) + LEAST_RUN <= target.x) return [rightOf(source), target.x];
	if (rightOf(target) + LEAST_RUN <= source.x) return [source.x, rightOf(target)];
	return undefined;
}

const straightSides = ({ isSelfCall }: FollowingMessage, ends: Ends) =>
	isSelfCall ? undefined : facingSides(ends);

/** The height at which a line through both points meets `x`, past the gap it leaves at its ends. */
const heightAt = (from: CanvasPoint, to: CanvasPoint, x: number) =>
	from.y + ((to.y - from.y) * (x - from.x)) / (to.x - from.x);

export const isLoop = (route: Route, ends: Ends) => {
	const [out, turn, back, into] = route;
	return (
		route.length === 4 &&
		out!.y === turn!.y &&
		turn!.x === back!.x &&
		back!.y === into!.y &&
		turn!.x > rightmost(ends)
	);
};

/** The middle of the side of a self-call's loop that its label stands beside. */
export const loopSide = (route: Route): CanvasPoint => ({
	x: Math.max(...route.map(({ x }) => x)),
	y: (route[0]!.y + route.at(-1)!.y) / 2,
});

/** How far down each end of a message sits, or undefined for a route a person has bent. */
function heightsOf(message: FollowingMessage): Pair | undefined {
	const { before, route } = message;
	const [first, last] = [route[0], route.at(-1)];
	if (!first || !last) return undefined;
	const sides = straightSides(message, before);
	if (!sides) return isLoop(route, before) ? [first.y, last.y] : undefined;
	if (route.length !== 2 || first.x === last.x) return undefined;
	const [source, target] = sides.map((x) => Math.round(heightAt(first, last, x) * 1000) / 1000) as [
		number,
		number,
	];
	return [source, target];
}

const isSameSize = (a: ConnectorEnd, b: ConnectorEnd) =>
	a.width === b.width && a.height === b.height;

const isOnlySideways = ({ after, before }: FollowingMessage) =>
	after.every(({ height, y }, end) => y === before[end]!.y && height === before[end]!.height);

const isCarried = (was: ConnectorEnd, now: ConnectorEnd) =>
	isSameSize(was, now) && (was.x !== now.x || was.y !== now.y);

/** The end that keeps its place: the one on the shape that moved, or on the one not resized. */
function leadingEnd({ after, before }: FollowingMessage): 0 | 1 {
	if (isCarried(before[0], after[0])) return 0;
	if (isCarried(before[1], after[1])) return 1;
	return isSameSize(before[0], after[0]) ? 0 : 1;
}

interface Slide {
	readonly index: number;
	readonly lead: 0 | 1;
	readonly led: number;
	/** How far down its shape the sliding end was. */
	readonly was: number;
}

type Span = readonly [low: number, high: number];

/** The part of a shape between the messages that stay, for the slides that were between them. */
function spanBetween(
	slides: readonly Slide[],
	{ height, y }: ConnectorEnd,
	fixed: readonly number[],
): Span {
	const margin = Math.min(SIDE_MARGIN, height / 4);
	const [first, last] = [slides[0]!.was, slides.at(-1)!.was];
	const above = Math.max(...fixed.filter((place) => place < first));
	const below = Math.min(...fixed.filter((place) => place >= first));
	const low = Math.max(y + margin, above + Math.min(LEAST_APART, first - above));
	const high = Math.min(y + height - margin, below - Math.min(LEAST_APART, below - last));
	return low <= high ? [low, high] : [(low + high) / 2, (low + high) / 2];
}

/** Fits places, given from the top down, into a span without letting them swap or meet. */
function fitted(slides: readonly Slide[], wanted: readonly number[], [low, high]: Span): number[] {
	const share = (high - low) / Math.max(1, slides.length - 1);
	const apart = slides.map(({ was }, index) =>
		index === 0 ? 0 : Math.min(LEAST_APART, share, was - slides[index - 1]!.was),
	);
	const placed = [...wanted];
	let limit = high;
	for (let index = placed.length - 1; index >= 0; index -= 1) {
		placed[index] = Math.min(placed[index]!, limit);
		limit = placed[index]! - apart[index]!;
	}
	limit = low;
	for (const [index, height] of placed.entries()) {
		placed[index] = Math.max(height, limit + apart[index]!);
		limit = placed[index]!;
	}
	return placed;
}

/** Slides whose shape keeps the same messages above and below them, from the top down. */
function betweenFixed(slides: readonly Slide[], fixed: readonly number[]): Slide[][] {
	const groups = new Map<number, Slide[]>();
	for (const slide of slides.toSorted((a, b) => a.was - b.was || a.led - b.led)) {
		const above = fixed.filter((place) => place < slide.was).length;
		groups.set(above, [...(groups.get(above) ?? []), slide]);
	}
	return [...groups.values()];
}

/** Keeps a loop open: ends at one height would leave a flat line that no longer reads as one. */
const openedFrom = (led: number, place: number, [low, high]: Span) => {
	if (Math.abs(place - led) >= LEAST_LOOP) return place;
	return led + LEAST_LOOP <= high || led - LEAST_LOOP < low ? led + LEAST_LOOP : led - LEAST_LOOP;
};

const heightOn = (was: ConnectorEnd, now: ConnectorEnd, height: number) =>
	isSameSize(was, now) ? height + now.y - was.y : height;

/**
 * Both ends of a self-call go with their own shapes. Its return ends in the middle of a small bar,
 * so that end can make way for the other one and still find its place again.
 */
function selfCallHeights({ after, before }: FollowingMessage, heights: Pair): Pair {
	const [source, target] = heights;
	const [from, bar] = [heightOn(before[0], after[0], source), after[1]];
	const middle = bar.y + bar.height / 2;
	const own = heightOn(before[1], bar, target);
	const to = bar.height <= SMALL_BAR && Math.abs(own - middle) <= LEAST_LOOP ? middle : own;
	if (Math.abs(to - from) >= LEAST_LOOP) return [from, to];
	return [from, to >= from ? from + LEAST_LOOP : from - LEAST_LOOP];
}

function drawnMessage(message: FollowingMessage, [from, to]: Pair): Route {
	const { after, before, route } = message;
	const sides = straightSides(message, after);
	if (sides)
		return [
			{ x: sides[0], y: from },
			{ x: sides[1], y: to },
		];
	const reach = straightSides(message, before) ? LOOP_REACH : route[1]!.x - rightmost(before);
	const outer = rightmost(after) + reach;
	return [
		{ x: rightOf(after[0]), y: from },
		{ x: outer, y: from },
		{ x: outer, y: to },
		{ x: rightOf(after[1]), y: to },
	];
}

/**
 * Draws messages again after an edit. The end on a shape that moved keeps its place on it, and the
 * other slides along its own shape to stay level, so moving the shape back restores every message.
 * It never passes a message that stays; `fixed` holds the heights of those by shape.
 * A route that is not a message's own straight line or loop is left undefined.
 */
export function messageRoutes(
	messages: readonly FollowingMessage[],
	fixed: ReadonlyMap<string, readonly number[]>,
): (Route | undefined)[] {
	const routes: (Route | undefined)[] = messages.map(() => undefined);
	const slides = new Map<string, Slide[]>();
	for (const [index, message] of messages.entries()) {
		const heights = heightsOf(message);
		if (!heights) continue;
		const { after, before, isSelfCall } = message;
		if (isSelfCall) {
			const [from, to] = heights;
			const placed: Pair =
				after[0].id === after[1].id
					? [heightOn(before[0], after[0], from), heightOn(before[1], after[1], to)]
					: selfCallHeights(message, heights);
			routes[index] = drawnMessage(message, placed);
			continue;
		}
		const lead = leadingEnd(message);
		const other = lead === 0 ? 1 : 0;
		const led = heights[lead] + after[lead].y - before[lead].y;
		const { id } = after[other];
		slides.set(id, [...(slides.get(id) ?? []), { index, lead, led, was: heights[other] }]);
	}
	for (const [id, onShape] of slides) {
		const staying = fixed.get(id) ?? [];
		for (const between of betweenFixed(onShape, staying)) {
			const [{ index: first, lead: firstLead }] = between as [Slide];
			const shape = messages[first]!.after[firstLead === 0 ? 1 : 0];
			const span = spanBetween(between, shape, staying);
			const isStraight = ({ index }: Slide) =>
				straightSides(messages[index]!, messages[index]!.after) !== undefined;
			const wanted = between.map((slide) => {
				const { index, led, was } = slide;
				const wasLoop = straightSides(messages[index]!, messages[index]!.before) === undefined;
				if (isStraight(slide)) return !wasLoop && isOnlySideways(messages[index]!) ? was : led;
				if (wasLoop && Math.abs(was - led) >= LEAST_LOOP) return was;
				return led + LOOP_REACH <= span[1] ? led + LOOP_REACH : led - LOOP_REACH;
			});
			for (const [at, place] of fitted(between, wanted, span).entries()) {
				const slide = between[at]!;
				const { index, lead, led } = slide;
				const other = isStraight(slide) ? place : openedFrom(led, place, span);
				routes[index] = drawnMessage(messages[index]!, lead === 0 ? [led, other] : [other, led]);
			}
		}
	}
	return routes;
}

export const loopOn = (shape: ConnectorEnd, loop: Route, down: number): Route =>
	loop.map(({ x, y }, index) => ({
		x: index === 0 || index === loop.length - 1 ? rightOf(shape) : x,
		y: y + down,
	}));

export function rowsWithin({ height, y }: ConnectorEnd, loop: Route): Pair {
	const heights = loop.map((point) => point.y);
	return [y + SIDE_MARGIN - Math.min(...heights), y + height - SIDE_MARGIN - Math.max(...heights)];
}

/** A shape a loop can go on, with how far the loop may move up and down it. */
export interface LoopPlace {
	readonly blockers: readonly Box[];
	readonly highest: number;
	readonly lowest: number;
	readonly parts: readonly Box[];
}

const mirrored = (spans: readonly Span[]): Span[] =>
	spans.map(([low, high]): Span => [-high, -low]).toReversed();

const byStart = (spans: readonly Span[]) => spans.toSorted(([a], [b]) => a - b);

/** The rows a loop can go on without touching anything, from the top down. */
function freeSpans({ blockers, highest, lowest, parts }: LoopPlace): Span[] {
	const taken = parts.flatMap((part) =>
		blockers
			.filter(({ width, x }) => x < part.x + part.width && part.x < x + width)
			.map(({ height, y }): Span => [y - part.y - part.height, y + height - part.y]),
	);
	const free: Span[] = [];
	let from = highest;
	for (const [above, below] of byStart(taken)) {
		const until = Math.min(Math.floor(above), lowest);
		if (from <= until) free.push([from, until]);
		from = Math.max(from, Math.ceil(below));
	}
	if (from <= lowest) free.push([from, lowest]);
	return free;
}

/** Rows `apart` from each other, `count` of them. */
interface Run {
	readonly count: number;
	readonly first: number;
}

/** As many rows as loops fit on, each as high as it can be. */
function packedRuns(spans: readonly Span[], apart: number): Run[] {
	const runs: Run[] = [];
	let next = -Infinity;
	for (const [low, high] of spans) {
		const first = Math.max(low, next);
		if (first > high) continue;
		const count = Math.floor((high - first) / apart) + 1;
		runs.push({ count, first });
		next = first + count * apart;
	}
	return runs;
}

function rowAt(runs: readonly Run[], index: number, apart: number): number | undefined {
	let left = index;
	for (const { count, first } of runs) {
		if (left < count) return first + left * apart;
		left -= count;
	}
	return undefined;
}

/**
 * The first row from 0 down in `free` that costs no other loop its room in `all`. The loop with
 * so many above it can go anywhere between its rows when all are packed upward and downward.
 */
function roomyRowBelow(
	free: readonly Span[],
	all: readonly Span[],
	apart: number,
): number | undefined {
	const [highest, lowest] = [
		packedRuns(byStart(all), apart),
		packedRuns(byStart(mirrored(all)), apart),
	];
	const total = highest.reduce((sum, { count }) => sum + count, 0);
	for (const [low, high] of free) {
		const from = Math.max(low, 0);
		if (from > high) continue;
		const reached = highest.reduce(
			(sum, { count, first }) =>
				first > from ? sum : sum + Math.min(count, Math.floor((from - first) / apart) + 1),
			0,
		);
		const latest = rowAt(lowest, total - reached, apart);
		if (reached > 0 && latest !== undefined && from <= -latest) return from;
		const next = rowAt(highest, reached, apart);
		if (next !== undefined && next <= high) return next;
	}
	return undefined;
}

/** The row nearest the loop's own, below it first, that leaves room for as many loops as it can. */
export function roomyRow(
	place: LoopPlace,
	places: readonly LoopPlace[],
	apart: number,
): number | undefined {
	const free = freeSpans(place);
	const all = places.flatMap(freeSpans);
	const below = roomyRowBelow(free, all, apart);
	if (below !== undefined) return below;
	const above = roomyRowBelow(mirrored(free), mirrored(all), apart);
	return above === undefined ? undefined : 0 - above;
}

/** The first row from the loop's own down that is clear, however far the place has to reach. */
export function endlessRow(place: LoopPlace): number | undefined {
	const spans = freeSpans({ ...place, lowest: Infinity });
	const span = spans.find(([, high]) => high >= 0);
	return span && Math.max(0, span[0]);
}
