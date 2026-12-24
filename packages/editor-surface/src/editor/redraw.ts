import { contentBox } from "../scene/hit-test";
import {
	type Box,
	boxOf,
	drawnBoxOf,
	type DrawingScene,
	isArrow,
	isText,
	type SceneElement,
} from "../scene/scene-elements";
import type { Redraw } from "./editor-model";

/** Must match the durations of the animations in canvas.css. */
const DRAWING_MILLISECONDS = 360;
const FIRST_SWEEP_MILLISECONDS = 620;
const LATER_SWEEP_MILLISECONDS = 160;

const LOOK = [
	"backgroundColor",
	"fileId",
	"fillStyle",
	"strokeColor",
	"strokeStyle",
	"strokeWidth",
	"text",
	"type",
] as const;

const SAME_PLACE = 1;

const pointsOf = ({ points }: SceneElement): readonly (readonly number[])[] =>
	Array.isArray(points) ? points : [];

/** An arrow with a new route is drawn again. Any other line stretches with the shape it belongs to. */
function runsAlike(before: SceneElement, after: SceneElement): boolean {
	const [old, now] = [pointsOf(before), pointsOf(after)];
	return (
		old.length === now.length &&
		(!isArrow(after) ||
			now.every((point, index) =>
				point.every((at, axis) => Math.abs(at - (old[index]?.[axis] ?? at)) <= SAME_PLACE),
			))
	);
}

const looksSame = (before: SceneElement, after: SceneElement) =>
	before === after ||
	(LOOK.every((field) => before[field] === after[field]) && runsAlike(before, after));

/** What has to be drawn anew and what has to go when `after` takes the place of `before`. */
export function redrawBetween(before: DrawingScene | null, after: DrawingScene): Redraw {
	const old = new Map(before?.elements.map((element) => [element.id, element]));
	const kept = new Set(
		after.elements
			.filter((element) => {
				const earlier = old.get(element.id);
				return earlier !== undefined && looksSame(earlier, element);
			})
			.map(({ id }) => id),
	);
	return {
		arriving: after.elements.flatMap(({ id }) => (kept.has(id) ? [] : [id])),
		before,
		elapsed: 0,
		leaving: before?.elements.filter(({ id }) => !kept.has(id)) ?? [],
	};
}

export const redrawEnds = ({ before }: Redraw, slide: number) =>
	(before ? slide + LATER_SWEEP_MILLISECONDS : FIRST_SWEEP_MILLISECONDS) + DRAWING_MILLISECONDS;

const between = (from: number, to: number, progress: number) => from + (to - from) * progress;

function slideFrom(before: SceneElement, after: SceneElement, progress: number): string {
	const [old, now] = [boxOf(before), boxOf(after)];
	const isStretched = !isText(after) && (old.width !== now.width || old.height !== now.height);
	if (old.x === now.x && old.y === now.y && !isStretched) return "";
	const place = `translate(${between(old.x, now.x, progress)} ${between(old.y, now.y, progress)})`;
	const share = (from: number, to: number) =>
		from > 0 && to > 0 ? between(from / to, 1, progress) : 1;
	const stretch = isStretched
		? ` scale(${share(old.width, now.width)} ${share(old.height, now.height)})`
		: "";
	return `${place}${stretch} translate(${-now.x} ${-now.y})`;
}

export interface ElementMotion {
	/** How long an arriving element waits before it is drawn; null for one that was already there. */
	readonly arrivesAfter: number | null;
	readonly slide: string;
}

const STILL: ElementMotion = { arrivesAfter: null, slide: "" };

/** How each element moves now. Arriving ones are drawn in one sweep from the top left. */
export function motionIn(
	scene: DrawingScene,
	redraw: Redraw | null,
	slide: number,
): (element: SceneElement) => ElementMotion {
	if (!redraw) return () => STILL;
	const { before, elapsed } = redraw;
	const arriving = new Set(redraw.arriving);
	const old = new Map(before?.elements.map((element) => [element.id, element]));
	const progress = 1 - Math.max(0, 1 - elapsed / slide) ** 3;
	const page: Box = contentBox(scene) ?? { height: 1, width: 1, x: 0, y: 0 };
	const [start, sweep] = before ? [slide, LATER_SWEEP_MILLISECONDS] : [0, FIRST_SWEEP_MILLISECONDS];
	return (element) => {
		if (arriving.has(element.id)) {
			const { x, y } = drawnBoxOf(element);
			const along = ((x - page.x) / page.width + (y - page.y) / page.height) / 2;
			const drawnAt = Math.min(1, isArrow(element) ? along + 0.1 : along);
			return {
				arrivesAfter: Math.round(start + sweep * drawnAt),
				slide: "",
			};
		}
		const earlier = old.get(element.id);
		return earlier && progress < 1
			? { arrivesAfter: null, slide: slideFrom(earlier, element, progress) }
			: STILL;
	};
}
