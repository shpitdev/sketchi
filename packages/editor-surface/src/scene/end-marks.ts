import type { CanvasPoint } from "@sketchi/drawing";

import { nearestOnRoute, pointAlong, type Route, routeLength } from "./connector-routes";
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

/** Whether a line is long enough to show a ring at both its ends beside their markers. */
export const showsBothRings = (route: Route) => routeLength(route) >= 2 * PAST_MARKER + RINGS_APART;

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

const otherEnd = ({ arrowId, end }: Pick<MarkableEnd, "arrowId" | "end">) =>
	endKey({ arrowId, end: end === "start" ? "end" : "start" });

/** The arrows with one of these rings at both ends. */
export function arrowsWithTwoRings(
	scene: DrawingScene,
	isCounted: (ringId: string) => boolean = () => true,
): ReadonlySet<string> {
	const rings = markedEnds(scene).filter(({ mark }) => isRing(mark) && isCounted(mark.id));
	const ringed = new Set(rings.map(endKey));
	return new Set(rings.flatMap((at) => (ringed.has(otherEnd(at)) ? [at.arrowId] : [])));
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
	const withTwo = arrowsWithTwoRings(from, (id) => copyIds.has(id));
	for (const { arrowId, box, end, mark, route: was } of markedEnds(from)) {
		const [arrowCopyId, ringId] = [copyIds.get(arrowId), copyIds.get(mark.id)];
		if (!isRing(mark) || arrowCopyId === undefined || ringId === undefined) continue;
		const arrow = redrawnIds.has(arrowCopyId) ? elementById(scene, arrowCopyId) : undefined;
		if (arrow) middles.set(ringId, ringMiddle(was, fromEnd(arrow, end), box, withTwo.has(arrowId)));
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
	const withTwo = arrowsWithTwoRings(before);
	for (const { arrowId, box, end, mark, route: was } of markedEnds(before)) {
		const arrow = changedIds.has(arrowId) ? elementById(scene, arrowId) : undefined;
		if (!arrow) continue;
		const now = fromEnd(arrow, end);
		middles.set(
			mark.id,
			isRing(mark)
				? ringMiddle(was, now, box, withTwo.has(arrowId))
				: wordsMiddle(now, box, wordsPlace(was, box)),
		);
	}
	return withMarksAt(scene, middles);
}
