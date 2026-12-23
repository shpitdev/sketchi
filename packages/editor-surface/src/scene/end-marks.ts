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
const WORDS_CLEARANCE = 4;
const WORDS_REACH = 16;
const LARGEST_SHARE = 0.4;

const isRing = (element: SceneElement) => rendererRoleOf(element) === "er-optional";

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

const overlaps = (a: Box, b: Box) =>
	a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** A box's half size along a line and across it. */
const halvesOf = ({ height, width }: Box, { x, y }: CanvasPoint) =>
	[
		(Math.abs(x) * width + Math.abs(y) * height) / 2,
		(Math.abs(y) * width + Math.abs(x) * height) / 2,
	] as const;

/** Where a mark sits by a line: how far along it, and how far to its left or right. */
function placeBy({ route }: MarkableEnd, box: Box) {
	const middle = middleOfBox(box);
	const { along, length } = nearestOnRoute(route, middle);
	const { point, toward } = pointAlong(route, along);
	const aside = toward.x * (middle.y - point.y) - toward.y * (middle.x - point.x);
	const [halfAlong, halfAcross] = halvesOf(box, toward);
	return {
		along,
		gap: Math.max(0, Math.hypot(middle.x - point.x, middle.y - point.y) - halfAcross),
		halfAcross,
		halfAlong,
		aside,
		length,
	};
}

/**
 * The arrow end each mark belongs to: an optional table's ring on the line, or the words a class
 * keeps beside it. Both are grouped with the shape at that end; its own rows are inside it.
 */
function markedEnds(scene: DrawingScene) {
	const marks = scene.elements.filter(
		(element) =>
			groupIdsOf(element).length > 0 &&
			(isRing(element) || (isText(element) && containerIdOf(element) === undefined)),
	);
	if (marks.length === 0) return [];
	const ends = endsByGroup(scene);
	const ringed = new Set<string>();
	return marks.flatMap((mark) => {
		const box = boxOf(mark);
		const nearest = groupIdsOf(mark)
			.flatMap((group) => ends.get(group) ?? [])
			.filter(({ arrowId, end, shape }) =>
				isRing(mark)
					? !ringed.has(`${arrowId}:${end}`)
					: rendererRoleOf(shape) === "class-box" && !overlaps(box, boxOf(shape)),
			)
			.map((at) => ({ ...at, place: placeBy(at, box) }))
			.filter(({ place }) => place.gap <= (isRing(mark) ? 0 : WORDS_REACH))
			.toSorted((a, b) => a.place.gap - b.place.gap || a.place.along - b.place.along)[0];
		if (!nearest) return [];
		if (isRing(mark)) ringed.add(`${nearest.arrowId}:${nearest.end}`);
		return [{ box, mark, ...nearest }];
	});
}

/** Keeps what marks the end of a changed arrow as far along and beside its line as it was. */
export function withEndMarksOnArrows(
	scene: DrawingScene,
	before: DrawingScene,
	changedIds: ReadonlySet<string>,
): DrawingScene {
	if (changedIds.size === 0) return scene;
	const middles = new Map<string, CanvasPoint>();
	for (const { arrowId, box, end, mark, place } of markedEnds(before)) {
		const arrow = changedIds.has(arrowId) ? elementById(scene, arrowId) : undefined;
		if (!arrow) continue;
		const route = fromEnd(arrow, end);
		const { toward } = pointAlong(route, place.along);
		const [halfAlong, halfAcross] = halvesOf(box, toward);
		// A line too short for its mark drew it in; the mark goes back out once there is room.
		const isDrawnIn = place.along >= place.length * LARGEST_SHARE - 0.5;
		const least = isRing(mark) ? RING_DISTANCE : halfAlong + WORDS_CLEARANCE;
		const kept = place.along - place.halfAlong + halfAlong;
		const { point, toward: ahead } = pointAlong(
			route,
			Math.min(isDrawnIn ? Math.max(kept, least) : kept, routeLength(route) * LARGEST_SHARE),
		);
		const aside = Math.sign(place.aside) * (Math.abs(place.aside) - place.halfAcross + halfAcross);
		middles.set(mark.id, { x: point.x - ahead.y * aside, y: point.y + ahead.x * aside });
	}
	return replaced(scene, (mark) => {
		const to = middles.get(mark.id);
		if (!to) return mark;
		const from = middleOfBox(boxOf(mark));
		const shift = { x: to.x - from.x, y: to.y - from.y };
		return Math.hypot(shift.x, shift.y) < 0.01 ? mark : shifted(mark, shift);
	});
}
