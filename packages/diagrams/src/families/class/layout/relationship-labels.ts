import { type AxisAlignedSegment, estimateTextWidth, segmentsFromPoints } from "@sketchi/drawing";

import { type ClassDiagram, type ClassRelationship } from "../document/class-schemas";
import { CLASS_END_RUN } from "./placement-spacing";

/** Multiplicities, roles and relationship names. */
export const LABEL_FONT_SIZE = 13;
export const LABEL_HEIGHT = Math.ceil(LABEL_FONT_SIZE * 1.35);
/** A label stands this far beside its line, clear of the widest head (an open arrow's wings). */
export const LABEL_OFFSET = 10;

/** The labels each end of a relationship carries: its multiplicity and its role. */
export function endLabels(relationship: ClassRelationship, end: "from" | "to"): string[] {
	return [
		relationship[end === "from" ? "fromMultiplicity" : "toMultiplicity"],
		relationship[end === "from" ? "fromRole" : "toRole"],
	].flatMap((text) => (text ? [text.trim()] : []));
}

export const labelWidth = (text: string) => Math.ceil(estimateTextWidth(text, LABEL_FONT_SIZE)) + 2;

/** A label broken at spaces into `lines` lines, the widest as narrow as it can be, never mid-word. */
function wrapLabel(text: string, lines: number): string {
	const words = text.split(/\s+/u);
	if (lines <= 1 || words.length < lines) return text;
	const width = (from: number, to: number) =>
		estimateTextWidth(words.slice(from, to).join(" "), LABEL_FONT_SIZE);
	// The narrowest widest line for the words from `from` on, over `count` lines.
	const memo = new Map<string, { readonly widest: number; readonly breaks: readonly number[] }>();
	const best = (from: number, count: number): { widest: number; breaks: readonly number[] } => {
		if (count === 1) return { widest: width(from, words.length), breaks: [] };
		const key = `${from}:${count}`;
		const known = memo.get(key);
		if (known) return known;
		let choice = { widest: Infinity, breaks: [] as readonly number[] };
		for (let to = from + 1; to <= words.length - count + 1; to += 1) {
			const rest = best(to, count - 1);
			const widest = Math.max(width(from, to), rest.widest);
			if (widest < choice.widest) choice = { widest, breaks: [to, ...rest.breaks] };
		}
		memo.set(key, choice);
		return choice;
	};
	const breaks = [0, ...best(0, lines).breaks, words.length];
	return breaks
		.slice(1)
		.map((to, index) => words.slice(breaks[index], to).join(" "))
		.join("\n");
}

/** Room kept between a label and every box, line and other label. */
const LABEL_CLEARANCE = 3;
/**
 * A label reads as its own line's only when every other line stands half again
 * as far off as its own, and at least this much further.
 */
const ATTRIBUTION_RATIO = 1.5;
const ATTRIBUTION_MARGIN = 8;
/**
 * A multiplicity or role reads as its own end's only when its middle stands
 * this near the end's tip and, by the rule above, the line's other tip
 * stands clearly further off.
 */
const END_LABEL_REACH = 110;

interface Rect {
	readonly left: number;
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
}

interface Point {
	readonly x: number;
	readonly y: number;
}

function rectsOverlap(a: Rect, b: Rect, gap: number): boolean {
	return (
		a.left < b.right + gap &&
		b.left < a.right + gap &&
		a.top < b.bottom + gap &&
		b.top < a.bottom + gap
	);
}

function rectTouchesSegment(rect: Rect, segment: AxisAlignedSegment, gap: number): boolean {
	return segment.orientation === "horizontal"
		? segment.staticCoordinate > rect.top - gap &&
				segment.staticCoordinate < rect.bottom + gap &&
				segment.max > rect.left - gap &&
				segment.min < rect.right + gap
		: segment.staticCoordinate > rect.left - gap &&
				segment.staticCoordinate < rect.right + gap &&
				segment.max > rect.top - gap &&
				segment.min < rect.bottom + gap;
}

function rectSegmentDistance(rect: Rect, segment: AxisAlignedSegment): number {
	const [x0, x1, y0, y1] =
		segment.orientation === "horizontal"
			? [segment.min, segment.max, segment.staticCoordinate, segment.staticCoordinate]
			: [segment.staticCoordinate, segment.staticCoordinate, segment.min, segment.max];
	return Math.hypot(
		Math.max(0, rect.left - x1, x0 - rect.right),
		Math.max(0, rect.top - y1, y0 - rect.bottom),
	);
}

/**
 * Where a label may go along one run of a line, nearest its start first: on
 * either side of the run, `along` units out from the run's start.
 */
function* labelSpots(
	from: Point,
	to: Point,
	width: number,
	height: number,
	sides: readonly (-1 | 1)[],
	start: number,
): Generator<Rect> {
	const length = Math.hypot(to.x - from.x, to.y - from.y);
	if (length < 1) return;
	const [dx, dy] = [(to.x - from.x) / length, (to.y - from.y) / length];
	const extent = Math.abs(dx) > 0.5 ? width : height;
	for (let along = start; along + extent <= Math.max(length, start + extent); along += 6) {
		for (const side of sides) {
			if (Math.abs(dx) > 0.5) {
				// A horizontal run: the label above (-1) or below (1) it.
				const left = dx > 0 ? from.x + along : from.x - along - width;
				const top = side < 0 ? from.y - LABEL_OFFSET + 4 - height : from.y + LABEL_OFFSET - 4;
				yield { left, top, right: left + width, bottom: top + height };
			} else {
				// A vertical run: the label right (1) or left (-1) of it.
				const top = dy > 0 ? from.y + along : from.y - along - height;
				const left = side > 0 ? from.x + LABEL_OFFSET : from.x - LABEL_OFFSET - width;
				yield { left, top, right: left + width, bottom: top + height };
			}
		}
		if (along + extent >= length) break;
	}
}

function rectPointDistance(rect: Rect, point: Point): number {
	return Math.hypot(
		Math.max(0, rect.left - point.x, point.x - rect.right),
		Math.max(0, rect.top - point.y, point.y - rect.bottom),
	);
}

/** A route from its start up to halfway along it. */
function halfway(points: readonly Point[]): Point[] {
	const lengths = points
		.slice(1)
		.map((point, index) => Math.hypot(point.x - points[index]!.x, point.y - points[index]!.y));
	let rest = lengths.reduce((sum, length) => sum + length, 0) / 2;
	const half = [points[0]!];
	for (const [index, length] of lengths.entries()) {
		const [from, to] = [points[index]!, points[index + 1]!];
		if (length >= rest) {
			const t = length > 0 ? rest / length : 0;
			half.push({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t });
			break;
		}
		half.push(to);
		rest -= length;
	}
	return half;
}

export interface RelationshipRoute {
	readonly id: string;
	readonly points: readonly Point[];
	readonly fromClass: string;
	readonly toClass: string;
}

export interface PlacedLabel {
	readonly id: string;
	readonly text: string;
	readonly rect: Rect;
	readonly groupId: string | undefined;
}

interface LabelSheet {
	readonly boxRects: readonly Rect[];
	readonly owned: readonly { readonly owner: string; readonly segment: AxisAlignedSegment }[];
	readonly segments: readonly AxisAlignedSegment[];
	readonly placed: Rect[];
	readonly labels: PlacedLabel[];
	unclear: number;
}

type Accept = (text: string) => (rect: Rect) => boolean;

/**
 * Place each multiplicity and role beside its end's first run, the two on
 * opposite sides of the line, and each relationship's name beside its
 * longest run, every one clear of the boxes, the lines and the others, and
 * clearly nearer its own line than any other, so none reads as another's;
 * a multiplicity or role also stays beside its own end's tip, clearly nearer
 * it than the line's other tip, so none reads as the other end's.
 */
export function placeRelationshipLabels(
	diagram: ClassDiagram,
	routes: readonly RelationshipRoute[],
	boxes: readonly {
		readonly x: number;
		readonly y: number;
		readonly width: number;
		readonly height: number;
	}[],
): { readonly labels: readonly PlacedLabel[]; readonly unclear: number } {
	const owned = routes.flatMap((route) =>
		segmentsFromPoints(route.points).map((segment) => ({ owner: route.id, segment })),
	);
	const sheet: LabelSheet = {
		boxRects: boxes.map((box) => ({
			left: box.x,
			top: box.y,
			right: box.x + box.width,
			bottom: box.y + box.height,
		})),
		owned,
		segments: owned.map((run) => run.segment),
		placed: [],
		labels: [],
		unclear: 0,
	};
	const byId = new Map(routes.map((route) => [route.id, route]));
	for (const relationship of diagram.relationships) {
		const route = byId.get(relationship.id);
		if (!route) continue;
		for (const end of ["from", "to"] as const) placeEndLabels(sheet, relationship, route, end);
	}
	for (const relationship of diagram.relationships) {
		const route = byId.get(relationship.id);
		if (!route || !relationship.label) continue;
		placeName(sheet, relationship, relationship.label, route);
	}
	return { labels: sheet.labels, unclear: sheet.unclear };
}

function collisions({ boxRects, segments, placed }: LabelSheet, rect: Rect): number {
	return (
		boxRects.filter((box) => rectsOverlap(rect, box, LABEL_CLEARANCE)).length +
		segments.filter((segment) => rectTouchesSegment(rect, segment, LABEL_CLEARANCE)).length +
		placed.filter((other) => rectsOverlap(rect, other, LABEL_CLEARANCE)).length
	);
}

function isFree(sheet: LabelSheet, rect: Rect): boolean {
	return collisions(sheet, rect) === 0;
}

// The text as drawn within its room.
function drawnRect(text: string, rect: Rect): Rect {
	const inset = {
		x: (labelWidth(text) - estimateTextWidth(text, LABEL_FONT_SIZE)) / 2,
		y: (text.split("\n").length * (LABEL_HEIGHT - LABEL_FONT_SIZE * 1.35)) / 2,
	};
	return {
		left: rect.left + inset.x,
		top: rect.top + inset.y,
		right: rect.right - inset.x,
		bottom: rect.bottom - inset.y,
	};
}

// Free, and the text as drawn within its room stands clearly nearer its own line.
function attributedTo(sheet: LabelSheet, owner: string): Accept {
	return (text) => (rect) => {
		if (!isFree(sheet, rect)) return false;
		const drawn = drawnRect(text, rect);
		let [own, other] = [Infinity, Infinity];
		for (const run of sheet.owned) {
			const distance = rectSegmentDistance(drawn, run.segment);
			if (run.owner === owner) own = Math.min(own, distance);
			else other = Math.min(other, distance);
		}
		return other >= Math.max(ATTRIBUTION_RATIO * own, own + ATTRIBUTION_MARGIN);
	};
}

function anywhereFree(sheet: LabelSheet): Accept {
	return () => (rect) => isFree(sheet, rect);
}

function addLabel(
	sheet: LabelSheet,
	id: string,
	text: string,
	rect: Rect,
	groupId: string | undefined,
): void {
	sheet.placed.push(rect);
	sheet.labels.push({ id, text, rect, groupId });
}

// The spots along the route from one end, nearest that end first.
function routeSpots(
	points: readonly Point[],
	width: number,
	height: number,
	sides: readonly (-1 | 1)[],
	start: number,
): Rect[] {
	return points
		.slice(0, -1)
		.flatMap((point, index) => [
			...labelSpots(point, points[index + 1]!, width, height, sides, index === 0 ? start : 6),
		]);
}

function placeTogether(
	sheet: LabelSheet,
	labels: readonly string[],
	points: readonly Point[],
	side: (index: number) => readonly (-1 | 1)[],
	accept: Accept,
): Rect[] | undefined {
	const rects: Rect[] = [];
	for (const [index, label] of labels.entries()) {
		const rect = routeSpots(points, labelWidth(label), LABEL_HEIGHT, side(index), 4).find(
			accept(label),
		);
		if (!rect) break;
		rects.push(rect);
		sheet.placed.push(rect);
	}
	sheet.placed.splice(sheet.placed.length - rects.length, rects.length);
	return rects.length === labels.length ? rects : undefined;
}

function placeEndLabels(
	sheet: LabelSheet,
	relationship: ClassRelationship,
	route: RelationshipRoute,
	end: "from" | "to",
): void {
	const labels = endLabels(relationship, end);
	if (labels.length === 0) return;
	const points = end === "from" ? route.points : route.points.toReversed();
	const [tip, far] = [points[0]!, points.at(-1)!];
	const owner = end === "from" ? route.fromClass : route.toClass;
	const keys = [
		relationship[end === "from" ? "fromMultiplicity" : "toMultiplicity"] && "multiplicity",
		relationship[end === "from" ? "fromRole" : "toRole"] && "role",
	].filter((key): key is string => typeof key === "string");
	// The text as drawn stands beside this end's tip, the other tip clearly further off.
	const beside = (text: string) => (rect: Rect) => {
		const drawn = drawnRect(text, rect);
		const [own, other] = [rectPointDistance(drawn, tip), rectPointDistance(drawn, far)];
		return (
			Math.hypot((drawn.left + drawn.right) / 2 - tip.x, (drawn.top + drawn.bottom) / 2 - tip.y) <=
				END_LABEL_REACH && other >= Math.max(ATTRIBUTION_RATIO * own, own + ATTRIBUTION_MARGIN)
		);
	};
	const near: Accept = (text) => {
		const here = beside(text);
		return (rect) => isFree(sheet, rect) && here(rect);
	};
	// On the end's first run, beside the end and clearly its own line's: two labels
	// on opposite sides, whichever way round fits, else together on one side; one
	// label on either side, nearest the end first.
	const line = attributedTo(sheet, relationship.id);
	const mine: Accept = (text) => {
		const [ownLine, here] = [line(text), beside(text)];
		return (rect) => ownLine(rect) && here(rect);
	};
	const sides: ((index: number) => readonly (-1 | 1)[])[] =
		labels.length === 2
			? [
					(index) => [index === 0 ? 1 : -1],
					(index) => [index === 0 ? -1 : 1],
					() => [1],
					() => [-1],
				]
			: [() => [1, -1]];
	// Failing that, each the nearest such spot on either side along the end's
	// half of the line; then the same beside the end, if nearer another line;
	// then opposite sides, then each the nearest free spot on either side along
	// the end's half; then, with none free, its first spot.
	const orders: (readonly (-1 | 1)[])[] =
		labels.length === 2
			? [
					[1, -1],
					[-1, 1],
				]
			: [[1], [-1]];
	const half = halfway(points);
	const nearest = (accept: Accept) =>
		sides
			.map((side) => placeTogether(sheet, labels, points.slice(0, 2), side, accept))
			.find(Boolean) ?? placeTogether(sheet, labels, half, () => [1, -1], accept);
	const clear = nearest(mine);
	if (!clear) sheet.unclear += labels.length;
	const anywhere = anywhereFree(sheet);
	const chosen =
		clear ??
		nearest(near) ??
		orders
			.map((order) => placeTogether(sheet, labels, half, (index) => [order[index]!], anywhere))
			.find(Boolean) ??
		placeTogether(sheet, labels, half, () => [1, -1], anywhere) ??
		labels.map((label) => routeSpots(points, labelWidth(label), LABEL_HEIGHT, [1, -1], 4)[0]!);
	for (const [index, rect] of chosen.entries())
		addLabel(
			sheet,
			`relationship:${relationship.id}:${end}:${keys[index]}`,
			labels[index]!,
			rect,
			`class:${owner}`,
		);
}

// Each name beside its longest run, else anywhere along its line past the end runs;
// a long name with no room on one line wraps onto up to five lines. A spot clearly
// its own line's comes first, then any free one.
function placeName(
	sheet: LabelSheet,
	relationship: ClassRelationship,
	name: string,
	route: RelationshipRoute,
): void {
	const { points } = route;
	const runs = points.slice(0, -1).map((point, index) => [point, points[index + 1]!] as const);
	const longest = runs.reduce((best, run) =>
		Math.hypot(run[1].x - run[0].x, run[1].y - run[0].y) >
		Math.hypot(best[1].x - best[0].x, best[1].y - best[0].y)
			? run
			: best,
	);
	const middle = {
		x: (longest[0].x + longest[1].x) / 2,
		y: (longest[0].y + longest[1].y) / 2,
	};
	const candidates = [1, 2, 3, 4, 5].map((lines) => wrapLabel(name.trim(), lines));
	const search = (text: string) => {
		const [width, height] = [labelWidth(text), text.split("\n").length * LABEL_HEIGHT];
		return [
			...routeSpots([middle, longest[1]], width, height, [-1, 1], 0),
			...routeSpots(points, width, height, [-1, 1], CLASS_END_RUN),
			...routeSpots(points, width, height, [-1, 1], 0),
		];
	};
	const first = (accept: Accept) =>
		candidates
			.map((text) => ({ text, rect: search(text).find(accept(text)) }))
			.find((candidate) => candidate.rect !== undefined);
	const clear = first(attributedTo(sheet, relationship.id));
	if (!clear) sheet.unclear += 1;
	const found = clear ?? first(anywhereFree(sheet));
	if (found) {
		addLabel(sheet, `relationship:${relationship.id}:name`, found.text, found.rect!, undefined);
		return;
	}
	// No free spot: the one that touches fewest boxes, lines and labels.
	const fallback = candidates
		.flatMap((text) => search(text).map((rect) => ({ text, rect, hits: collisions(sheet, rect) })))
		.reduce((best, candidate) => (candidate.hits < best.hits ? candidate : best));
	addLabel(sheet, `relationship:${relationship.id}:name`, fallback.text, fallback.rect, undefined);
}
