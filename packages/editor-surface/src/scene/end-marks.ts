import type { CanvasPoint } from "@sketchi/drawing";

import { type Ends, nearestOnRoute, pointAlong, type Route, routeLength } from "./connector-routes";
import {
	ARROW_ENDS,
	type ArrowEnd,
	bindingOf,
	type Box,
	boxOf,
	containerIdOf,
	type DrawingScene,
	elementById,
	groupIdsOf,
	isArrow,
	isText,
	middleOfBox,
	rendererRoleOf,
	replaced,
	routeOf,
	type SceneElement,
	shifted,
} from "./scene-elements";

const RING_DISTANCE = 32;
const LARGEST_RING_SHARE = 0.4;
/** From a table to the middle of the nearest ring that leaves the marker at the end of a line bare. */
const PAST_MARKER = 28;
/** Between the middles of two rings that read as two. */
const RINGS_APART = 18;
const SMALLEST_RING_SHARE = 0.25;
/** How far along a line the marker at its end reaches, and a ring there with its stroke. */
const MARKER_REACH = 20;
const RING_REACH = RING_DISTANCE + 7;
/** From a line to a table beside it that leaves a gap to the marker or ring on the line. */
const BESIDE_MARKS = 12;
/** From a line to a table beside it that meets the marker or ring as they are drawn. */
export const TOUCHING_MARKS = 10;
/** Two ends that fit a ring this nearly alike could each be the one it was drawn on. */
const RING_TELLS_APART = 2;
/** How far a class's words stand from an upright line and from a level one. */
const WORDS_ASIDE = { level: 6, upright: 11 } as const;
const WORDS_REACH = 8;

export const isRing = (element: SceneElement) => rendererRoleOf(element) === "er-optional";

interface MarkableEnd {
	readonly arrowId: string;
	readonly end: ArrowEnd;
	/** The arrow's points, from this end to the other. */
	readonly route: Route;
	readonly shape: SceneElement;
}

const fromEnd = (arrow: SceneElement, end: ArrowEnd): Route =>
	end === "start" ? routeOf(arrow) : routeOf(arrow).toReversed();

function endsByGroup(scene: DrawingScene): ReadonlyMap<string, readonly MarkableEnd[]> {
	const ends = new Map<string, MarkableEnd[]>();
	for (const arrow of scene.elements.filter(isArrow))
		for (const end of ARROW_ENDS) {
			const shape = elementById(scene, bindingOf(arrow, end)?.elementId ?? "");
			if (!shape) continue;
			for (const group of groupIdsOf(shape)) {
				const known = ends.get(group) ?? [];
				known.push({ arrowId: arrow.id, end, route: fromEnd(arrow, end), shape });
				ends.set(group, known);
			}
		}
	return ends;
}

/** A box's half size along a line and across it. */
const halvesOf = ({ height, width }: Box, { x, y }: CanvasPoint) =>
	[
		(Math.abs(x) * width + Math.abs(y) * height) / 2,
		(Math.abs(y) * width + Math.abs(x) * height) / 2,
	] as const;

const fromTip = (route: Route) => {
	const { point, toward } = pointAlong(route, 0);
	return { tip: point, toward };
};

const asideOf = ({ x }: CanvasPoint) =>
	Math.abs(x) < 0.5 ? WORDS_ASIDE.upright : WORDS_ASIDE.level;

/**
 * Where words sit by the first run of a line. Measured from its tip only, so the place is the same
 * however short the run gets and wherever the line turns next.
 */
function wordsPlace(route: Route, box: Box) {
	const { tip, toward } = fromTip(route);
	const middle = middleOfBox(box);
	const [dx, dy] = [middle.x - tip.x, middle.y - tip.y];
	const [halfAlong, halfAcross] = halvesOf(box, toward);
	const across = toward.x * dy - toward.y * dx;
	return {
		clear: toward.x * dx + toward.y * dy - halfAlong,
		loose: Math.abs(across) - halfAcross - asideOf(toward),
		side: Math.sign(across),
	};
}

function wordsMiddle(
	route: Route,
	box: Box,
	{ clear, loose, side }: ReturnType<typeof wordsPlace>,
): CanvasPoint {
	const { tip, toward } = fromTip(route);
	const [halfAlong, halfAcross] = halvesOf(box, toward);
	const [along, aside] = [clear + halfAlong, side * (loose + halfAcross + asideOf(toward))];
	return {
		x: tip.x + toward.x * along - toward.y * aside,
		y: tip.y + toward.y * along + toward.x * aside,
	};
}

/** The shortest line that keeps one ring off its tables, though not off the markers. */
const SHORTEST_RINGED = BESIDE_MARKS / LARGEST_RING_SHARE;
/** The shortest line that shows one ring between bare markers; its ends stand just off the tables. */
const ROOM_FOR_ONE_RING = 2 * PAST_MARKER - 0.01;
const ROOM_FOR_TWO_RINGS = 2 * PAST_MARKER + RINGS_APART;

/** Whether a line is long enough for its rings to stand clear of the markers at both its ends. */
export const isLongEnoughForRings = (route: Route, rings: number) =>
	routeLength(route) >= ([SHORTEST_RINGED, ROOM_FOR_ONE_RING][rings] ?? ROOM_FOR_TWO_RINGS);

/** Whether a line is too short for two rings, or puts its only one against a table. */
export const squeezesRings = (route: Route, rings: number) =>
	rings > 1 ? !isLongEnoughForRings(route, rings) : routeLength(route) < SHORTEST_RINGED;

/** Whether a line turns before it is past the marker at one of its ends, which is then drawn small. */
export const turnsAtMarker = (route: Route) =>
	route.length > 2 &&
	[route, route.toReversed()].some(
		([tip, bend]) => Math.hypot(bend!.x - tip!.x, bend!.y - tip!.y) <= MARKER_REACH,
	);

/** How long a marker is on a run with room for it, and how its strokes slant from the line. */
const MARKER_SIZE = 20;
const MARKER_SLANT = (25 * Math.PI) / 180;
const STROKE = 2;

/** The strokes of a marker: a foot spread at the table, a bar across the line, or both. */
export interface MarkerStrokes {
	readonly hasBar: boolean;
	readonly hasFoot: boolean;
	readonly size: number;
}

/** The marker at the start of a route, which is drawn smaller on a short first run. */
export const markerStrokes = ([tip, bend]: Route, head: unknown): MarkerStrokes => ({
	hasBar: head === "crowfoot_one" || head === "crowfoot_one_or_many",
	hasFoot: head === "crowfoot_many" || head === "crowfoot_one_or_many",
	size: Math.min(MARKER_SIZE, Math.hypot(bend!.x - tip!.x, bend!.y - tip!.y) / 2),
});

const barFromTable = ({ size }: MarkerStrokes) => size * Math.cos(MARKER_SLANT);
const spreadOf = ({ size }: MarkerStrokes) => size * Math.sin(MARKER_SLANT);

/** How far a marker reaches to either side of its line at a distance from the table. */
function reachAt(marker: MarkerStrokes, distance: number): number {
	const { hasBar, hasFoot, size } = marker;
	if (hasBar && Math.abs(distance - barFromTable(marker)) < STROKE) return spreadOf(marker);
	const foot = Math.min(spreadOf(marker), Math.max(0, size - distance) * Math.tan(MARKER_SLANT));
	return hasFoot ? foot : 0;
}

/** How far apart two lines must end on one side of a table for their markers not to touch. */
export function roomForMarkers(a: MarkerStrokes, b: MarkerStrokes): number {
	const barBeside = (one: MarkerStrokes, other: MarkerStrokes) =>
		one.hasBar ? spreadOf(one) + reachAt(other, barFromTable(one)) : 0;
	return STROKE + Math.max(reachAt(a, 0) + reachAt(b, 0), barBeside(a, b), barBeside(b, a));
}

/** The first part of a route, up to this far along it. */
function firstPart(route: Route, reach: number): Route {
	const part = [route[0]!];
	let left = reach;
	for (const [index, to] of route.slice(1).entries()) {
		const from = route[index]!;
		const run = Math.hypot(to.x - from.x, to.y - from.y);
		const share = run > left ? left / run : 1;
		part.push({ x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share });
		left -= run;
		if (left <= 0) break;
	}
	return part;
}

/**
 * Whether a line passes so close to one of these shapes that the marker or ring at one of its ends
 * meets it, or to the tables it joins where those are given.
 */
export function crowdsMarks(
	route: Route,
	others: readonly Box[],
	ringed: ReadonlySet<ArrowEnd>,
	joined?: Ends,
	room = BESIDE_MARKS,
): boolean {
	const isBeside = (from: CanvasPoint, to: CanvasPoint, { height, width, x, y }: Box) =>
		Math.min(from.x, to.x) < x + width + room &&
		Math.max(from.x, to.x) > x - room &&
		Math.min(from.y, to.y) < y + height + room &&
		Math.max(from.y, to.y) > y - room;
	return ARROW_ENDS.some((end) => {
		const [own, other] = end === "start" ? (joined ?? []) : (joined?.toReversed() ?? []);
		const past = other && other.id !== own?.id ? [other, ...others] : others;
		const reach = Math.min(
			ringed.has(end) ? RING_REACH : MARKER_REACH,
			routeLength(route) / 2 - BESIDE_MARKS,
		);
		if (reach <= 0) return false;
		const marked = firstPart(end === "start" ? route : route.toReversed(), reach);
		return marked.slice(1).some((to, index) => {
			const beside = index > 0 && own ? [own, ...past] : past;
			return beside.some((box) => isBeside(marked[index]!, to, box));
		});
	});
}

/** How far along a line a ring may be: short of the ring at the other end, or of halfway there. */
function farthestRing(length: number, hasOther: boolean): number {
	const share = length * LARGEST_RING_SHARE;
	return hasOther
		? Math.max(length * SMALLEST_RING_SHARE, Math.min(share, (length - RINGS_APART) / 2))
		: Math.max(share, Math.min(RING_DISTANCE, length / 2, length - PAST_MARKER));
}

/** Where a ring sits on its line, as far from its table as it was if the line is long enough. */
function ringMiddle(was: Route, now: Route, box: Box, hasOther: boolean): CanvasPoint {
	const { along, length } = nearestOnRoute(was, middleOfBox(box));
	const lengthNow = routeLength(now);
	if (Math.abs(lengthNow - length) < 0.01) return pointAlong(now, along).point;
	// A line too short for its ring drew it in; the ring goes back out once there is room.
	const drawnInAt = Math.min(farthestRing(length, hasOther), length * LARGEST_RING_SHARE);
	const wanted = along >= drawnInAt - 0.5 ? Math.max(along, RING_DISTANCE) : along;
	return pointAlong(now, Math.min(wanted, farthestRing(lengthNow, hasOther))).point;
}

/** How far a ring is from a line, and along that line from where one is drawn on it. */
function ringPlace(route: Route, box: Box) {
	const { along, length, offset } = nearestOnRoute(route, middleOfBox(box));
	const [nearest, farthest] = [true, false].map((hasOther) =>
		Math.min(RING_DISTANCE, farthestRing(length, hasOther)),
	) as [number, number];
	return {
		astray: Math.max(0, nearest - along, along - farthest),
		gap: Math.hypot(offset.x, offset.y),
	};
}

/** How well a mark fits the end of an arrow, from 0 for a perfect fit; undefined if it does not. */
function misfit(mark: SceneElement, box: Box, { route, shape }: MarkableEnd): number | undefined {
	if (isRing(mark)) {
		const { astray, gap } = ringPlace(route, box);
		return gap <= box.width / 2 ? gap + astray / 1000 : undefined;
	}
	if (rendererRoleOf(shape) !== "class-box") return undefined;
	const { clear, loose } = wordsPlace(route, box);
	return clear >= 0 && Math.abs(loose) <= WORDS_REACH ? Math.abs(loose) + clear / 10 : undefined;
}

const endKey = ({ arrowId, end }: Pick<MarkableEnd, "arrowId" | "end">) => `${arrowId}:${end}`;

/**
 * The arrow end each mark belongs to: an optional table's ring on the line, or the words a class
 * keeps beside it. Both are grouped with the shape at that end; its own rows are behind the end.
 */
function markedEnds(scene: DrawingScene, ends = endsByGroup(scene)) {
	const marks = scene.elements.filter(
		(element) =>
			groupIdsOf(element).length > 0 &&
			(isRing(element) || (isText(element) && containerIdOf(element) === undefined)),
	);
	if (marks.length === 0) return [];
	const ringed = new Set<string>();
	return marks.flatMap((mark) => {
		const box = boxOf(mark);
		const [nearest] = groupIdsOf(mark)
			.flatMap((group) => ends.get(group) ?? [])
			.flatMap((at) => {
				const cost = misfit(mark, box, at);
				const isTaken = isRing(mark) && ringed.has(endKey(at));
				return cost === undefined || isTaken ? [] : [{ ...at, cost }];
			})
			.toSorted((a, b) => a.cost - b.cost);
		if (!nearest) return [];
		if (isRing(mark)) ringed.add(endKey(nearest));
		return [{ box, mark, ...nearest }];
	});
}

/** The ends of each arrow that have one of these rings. */
export function ringedEndsByArrow(
	scene: DrawingScene,
	isCounted: (ringId: string) => boolean = () => true,
): ReadonlyMap<string, ReadonlySet<ArrowEnd>> {
	const ringed = new Map<string, Set<ArrowEnd>>();
	for (const { arrowId, end, mark } of markedEnds(scene)) {
		if (!isRing(mark) || !isCounted(mark.id)) continue;
		ringed.set(arrowId, (ringed.get(arrowId) ?? new Set()).add(end));
	}
	return ringed;
}

/** From the middle of a ring to one on another line that leaves a gap between them as drawn. */
const BESIDE_RING = 16;

/** From the middle of a ring to another arrow's line that leaves a gap between them as drawn. */
const BESIDE_STROKE = 12;

const crowdsRing = (a: CanvasPoint, b: CanvasPoint) =>
	Math.hypot(a.x - b.x, a.y - b.y) < BESIDE_RING - 0.01;

/** Whether one of these middles of rings is too near one of the others. */
export const crowdRings = (rings: readonly CanvasPoint[], others: readonly CanvasPoint[]) =>
	rings.some((ring) => others.some((other) => crowdsRing(ring, other)));

/** Whether another arrow's line comes too near a ring with this middle. */
export function crowdsStroke(ring: CanvasPoint, route: Route): boolean {
	const { offset } = nearestOnRoute(route, ring);
	return Math.hypot(offset.x, offset.y) < BESIDE_STROKE - 0.01;
}

export interface ArrowRings {
	readonly ends: ReadonlySet<ArrowEnd>;
	readonly middles: readonly CanvasPoint[];
	/** The middles of the rings once the arrow is drawn on another route. */
	readonly middlesOn: (route: Route) => readonly CanvasPoint[];
	readonly ringIds: readonly string[];
}

/** The rings on each arrow that has any. */
export function ringsByArrow(
	scene: DrawingScene,
	isCounted: (id: string) => boolean = () => true,
): ReadonlyMap<string, ArrowRings> {
	const onArrows = new Map<string, ReturnType<typeof markedEnds>>();
	for (const marked of markedEnds(scene)) {
		const { arrowId, mark } = marked;
		if (!isRing(mark) || !isCounted(arrowId) || !isCounted(mark.id)) continue;
		onArrows.set(arrowId, [...(onArrows.get(arrowId) ?? []), marked]);
	}
	return new Map(
		[...onArrows].map(([arrowId, rings]) => {
			const ends = new Set(rings.map(({ end }) => end));
			const middlesOn = (route: Route) =>
				rings.map(({ box, end, route: was }) =>
					ringMiddle(was, end === "start" ? route : route.toReversed(), box, ends.size === 2),
				);
			const middles = rings.map(({ box }) => middleOfBox(box));
			return [arrowId, { ends, middles, middlesOn, ringIds: rings.map(({ mark }) => mark.id) }];
		}),
	);
}

/** The arrows whose rings come too near another arrow's once drawn on these routes. */
export function newlyCrowdedRings(
	before: DrawingScene,
	routeNow: (arrowId: string) => Route | undefined,
): ReadonlySet<string> {
	const crowded = new Set<string>();
	const rings = [...ringsByArrow(before)].flatMap(([arrowId, { middles, middlesOn }]) => {
		const route = routeNow(arrowId);
		const now = route ? middlesOn(route) : middles;
		return middles.map((from, index) => ({ arrowId, from, to: now[index]! }));
	});
	for (const [index, a] of rings.entries())
		for (const b of rings.slice(index + 1)) {
			if (a.arrowId === b.arrowId || !crowdsRing(a.to, b.to) || crowdsRing(a.from, b.from))
				continue;
			crowded.add(a.arrowId).add(b.arrowId);
		}
	return crowded;
}

export interface RingedEnd {
	readonly arrowId: string;
	readonly end: ArrowEnd;
	readonly ring: SceneElement;
	readonly table: SceneElement;
}

/**
 * The rings on the ends of these arrows, each with the optional table it is grouped with. A ring
 * that could as well be on another arrow's end that has none is left out.
 */
export function ringedEnds(
	scene: DrawingScene,
	arrowIds: ReadonlySet<string>,
): readonly RingedEnd[] {
	const ends = endsByGroup(scene);
	const rings = markedEnds(scene, ends).filter(({ mark }) => isRing(mark));
	const ringed = new Set(rings.map(endKey));
	return rings.flatMap(({ arrowId, box, end, mark, route, shape }) => {
		if (!arrowIds.has(arrowId)) return [];
		const place = ringPlace(route, box);
		const other = groupIdsOf(mark)
			.flatMap((group) => ends.get(group) ?? [])
			.find((at) => {
				if (arrowIds.has(at.arrowId) || ringed.has(endKey(at))) return false;
				const { astray, gap } = ringPlace(at.route, box);
				return (
					Math.abs(gap - place.gap) <= RING_TELLS_APART &&
					Math.abs(astray - place.astray) <= RING_TELLS_APART
				);
			});
		if (!other) return [{ arrowId, end, ring: mark, table: shape }];
		ringed.add(endKey(other));
		return [];
	});
}

const withMarksAt = (scene: DrawingScene, middles: ReadonlyMap<string, CanvasPoint>) =>
	replaced(scene, (mark) => {
		const to = middles.get(mark.id);
		if (!to) return mark;
		const from = middleOfBox(boxOf(mark));
		const shift = { x: to.x - from.x, y: to.y - from.y };
		return Math.hypot(shift.x, shift.y) < 0.01 ? mark : shifted(mark, shift);
	});

/** Puts rings copied with an arrow as far along its redrawn copy as they were along the arrow. */
export function withRingsOnCopies(
	scene: DrawingScene,
	from: DrawingScene,
	copyIds: ReadonlyMap<string, string>,
	redrawnIds: ReadonlySet<string>,
): DrawingScene {
	const middles = new Map<string, CanvasPoint>();
	const ringed = ringedEndsByArrow(from, (id) => copyIds.has(id));
	for (const { arrowId, box, end, mark, route: was } of markedEnds(from)) {
		const [arrowCopyId, ringId] = [copyIds.get(arrowId), copyIds.get(mark.id)];
		if (!isRing(mark) || arrowCopyId === undefined || ringId === undefined) continue;
		const arrow = redrawnIds.has(arrowCopyId) ? elementById(scene, arrowCopyId) : undefined;
		if (!arrow) continue;
		const hasOther = ringed.get(arrowId)?.size === 2;
		middles.set(ringId, ringMiddle(was, fromEnd(arrow, end), box, hasOther));
	}
	return withMarksAt(scene, middles);
}

/** Keeps what marks the end of a changed arrow where it was by that end. */
export function withEndMarksOnArrows(
	scene: DrawingScene,
	before: DrawingScene,
	changedIds: ReadonlySet<string>,
): DrawingScene {
	if (changedIds.size === 0) return scene;
	const middles = new Map<string, CanvasPoint>();
	const ringed = ringedEndsByArrow(before);
	for (const { arrowId, box, end, mark, route: was } of markedEnds(before)) {
		const arrow = changedIds.has(arrowId) ? elementById(scene, arrowId) : undefined;
		if (!arrow) continue;
		const now = fromEnd(arrow, end);
		middles.set(
			mark.id,
			isRing(mark)
				? ringMiddle(was, now, box, ringed.get(arrowId)?.size === 2)
				: wordsMiddle(now, box, wordsPlace(was, box)),
		);
	}
	return withMarksAt(scene, middles);
}
