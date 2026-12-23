import type { CanvasPoint } from "@sketchi/drawing";

import type { ConnectorEnd, Ends, Route } from "./connector-routes";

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
const SIDE_MARGIN = 4;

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

const isLoop = (route: Route, ends: Ends) => {
	const [out, turn, back, into] = route;
	return (
		route.length === 4 &&
		out!.y === turn!.y &&
		turn!.x === back!.x &&
		back!.y === into!.y &&
		turn!.x > rightmost(ends)
	);
};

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

const isCarried = (was: ConnectorEnd, now: ConnectorEnd) =>
	isSameSize(was, now) && (was.x !== now.x || was.y !== now.y);

/** The end that keeps its place: the one on the shape that moved, or on the one not resized. */
function leadingEnd({ after, before }: FollowingMessage): 0 | 1 {
	if (isCarried(before[0], after[0])) return 0;
	if (isCarried(before[1], after[1])) return 1;
	return isSameSize(before[0], after[0]) ? 0 : 1;
}

/** Fits heights, given from the top down, into a span without letting them swap or meet. */
function fitted(heights: readonly number[], low: number, high: number): number[] {
	const share = (high - low) / Math.max(1, heights.length - 1);
	const apart = heights.map((height, index) =>
		index === 0 ? 0 : Math.min(LEAST_APART, share, height - heights[index - 1]!),
	);
	const placed = [...heights];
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

interface Slide {
	readonly index: number;
	readonly led: number;
	readonly lead: 0 | 1;
	readonly wanted: number;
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
 * A route that is not a message's own straight line or loop is left undefined.
 */
export function messageRoutes(messages: readonly FollowingMessage[]): (Route | undefined)[] {
	const routes: (Route | undefined)[] = messages.map(() => undefined);
	const slides = new Map<string, Slide[]>();
	for (const [index, message] of messages.entries()) {
		const heights = heightsOf(message);
		if (!heights) continue;
		const { after, before } = message;
		const lead = leadingEnd(message);
		const other = lead === 0 ? 1 : 0;
		const led = heights[lead] + after[lead].y - before[lead].y;
		const wasStraight = straightSides(message, before) !== undefined;
		const isStraight = straightSides(message, after) !== undefined;
		const wanted = isStraight ? led : wasStraight ? led + LOOP_REACH : heights[other];
		const { id } = after[other];
		slides.set(id, [...(slides.get(id) ?? []), { index, lead, led, wanted }]);
	}
	for (const onShape of slides.values()) {
		const inOrder = onShape.toSorted((a, b) => a.wanted - b.wanted);
		const { after } = messages[inOrder[0]!.index]!;
		const { height, y } = after[inOrder[0]!.lead === 0 ? 1 : 0];
		const margin = Math.min(SIDE_MARGIN, height / 4);
		const places = fitted(
			inOrder.map(({ wanted }) => wanted),
			y + margin,
			y + height - margin,
		);
		for (const [at, { index, lead, led }] of inOrder.entries()) {
			const place = places[at]!;
			routes[index] = drawnMessage(messages[index]!, lead === 0 ? [led, place] : [place, led]);
		}
	}
	return routes;
}
