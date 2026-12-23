import type { ExcalidrawElement } from "../excalidraw/scene";
import { estimateTextWidth, wrapTextToWidth } from "../geometry/text-metrics";
import { type DrawnElement, isDrawnElement, type Point } from "./drawn-element";
import {
	type Bounds,
	boundsOf,
	elementBounds,
	lineLabelCenter,
	linePath,
	pointsAlong,
} from "./element-bounds";

/** Excalidraw wraps an arrow's label to this share of the arrow, or to this many letters if wider. */
const NATIVE_WRAP = { arrowShare: 0.7, letters: 11 } as const;
const STEP = 4;
const MOST_PLACES = 240;
const ROOM = { arrowhead: 32, bend: 12 } as const;
const SHARP_TURN = Math.PI / 6;
const COST = { crossedLine: 2_000, tightness: 20 } as const;
const COVERABLE = new Set([
	"diamond",
	"ellipse",
	"embeddable",
	"iframe",
	"image",
	"rectangle",
	"text",
]);

interface Size {
	readonly height: number;
	readonly width: number;
}

interface Arrow extends DrawnElement {
	readonly points: readonly Point[];
}

interface Run {
	readonly arrowId: string;
	readonly bounds: Bounds;
	readonly from: Point;
	readonly to: Point;
}

interface LooseLabel {
	readonly arrow: Arrow;
	readonly label: DrawnElement;
	readonly size: Size;
}

const boundsAt = ([x, y]: Point, { height, width }: Size): Bounds => ({
	bottom: y + height / 2,
	left: x - width / 2,
	right: x + width / 2,
	top: y - height / 2,
});

const overlaps = (a: Bounds, b: Bounds) =>
	a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

const encloses = (outer: Bounds, inner: Bounds) =>
	outer.left <= inner.left &&
	outer.top <= inner.top &&
	outer.right >= inner.right &&
	outer.bottom >= inner.bottom;

const gapTo = ({ bottom, left, right, top }: Bounds, [x, y]: Point) =>
	Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));

const isArrow = (element: DrawnElement): element is Arrow =>
	element.type === "arrow" && element.points !== undefined && element.points.length > 1;

const routeOf = ({ points, x, y }: Arrow) =>
	points.map((point): Point => [point[0] + x, point[1] + y]);

/** The straight pieces an arrow is drawn with. */
function runsOf(arrow: Arrow): readonly Run[] {
	const path = linePath(arrow);
	return path.slice(1).map((to, index) => {
		const from = path[index]!;
		return { arrowId: arrow.id, bounds: boundsOf([from, to]), from, to };
	});
}

function isCrossedBy(box: Bounds, { bounds, from, to }: Run): boolean {
	if (!overlaps(box, bounds)) return false;
	const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
	const [x, y] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
	const offset = Math.abs(dx * (y - from[1]) - dy * (x - from[0]));
	const [width, height] = [box.right - box.left, box.bottom - box.top];
	return offset <= (Math.abs(dx) * height + Math.abs(dy) * width) / 2;
}

const lengthOf = (route: readonly Point[]) =>
	route
		.slice(1)
		.reduce(
			(sum, [x, y], index) => sum + Math.hypot(x - route[index]![0], y - route[index]![1]),
			0,
		);

const sharpTurns = (route: readonly Point[]) =>
	route.slice(1, -1).filter((turn, index) => {
		const [from, to] = [route[index]!, route[index + 2]!];
		const bend = Math.abs(
			Math.atan2(to[1] - turn[1], to[0] - turn[0]) -
				Math.atan2(turn[1] - from[1], turn[0] - from[0]),
		);
		return Math.min(bend, 2 * Math.PI - bend) > SHARP_TURN;
	});

/** The size Excalidraw gives a label once an arrow holds it. */
function nativeSize(label: DrawnElement, typed: string, arrow: Arrow): Size {
	const { fontSize = 20, lineHeight = 1.25 } = label;
	const room = Math.max(
		NATIVE_WRAP.letters * fontSize,
		NATIVE_WRAP.arrowShare * Math.abs(arrow.width),
	);
	const words = wrapTextToWidth(typed, room, fontSize);
	return {
		height: Math.ceil(words.split("\n").length * fontSize * lineHeight),
		width: Math.max(1, Math.ceil(estimateTextWidth(words, fontSize))),
	};
}

/** The share of its arrow at which a label reads best, or undefined where it would hide something. */
function clearestShare(
	{ arrow, label, size }: LooseLabel,
	taken: readonly Bounds[],
	runs: readonly Run[],
): number | undefined {
	const route = routeOf(arrow);
	const path = linePath(arrow);
	const { bottom, left, right, top } = boundsOf(path);
	const reach: Bounds = {
		bottom: bottom + size.height / 2,
		left: left - size.width / 2,
		right: right + size.width / 2,
		top: top - size.height / 2,
	};
	const nearBoxes = taken.filter((box) => overlaps(reach, box));
	const nearRuns = runs.filter(
		({ arrowId, bounds }) => arrowId !== arrow.id && overlaps(reach, bounds),
	);
	const drawnAt: Point = [label.x + label.width / 2, label.y + label.height / 2];
	const end = route.at(-1)!;
	const bends = [route[0]!, ...sharpTurns(route)];
	const steps = Math.min(MOST_PLACES, Math.max(2, Math.ceil(lengthOf(route) / STEP)));
	const shares = Array.from({ length: steps + 1 }, (_, step) => step / steps);
	const places = pointsAlong(path, shares)
		.map((point, step) => {
			const box = boundsAt(point, size);
			const tightness =
				Math.max(0, ROOM.arrowhead - gapTo(box, end)) +
				bends.reduce((sum, bend) => sum + Math.max(0, ROOM.bend - gapTo(box, bend)), 0);
			const cost =
				tightness * COST.tightness + Math.hypot(point[0] - drawnAt[0], point[1] - drawnAt[1]);
			return { box, cost, share: shares[step]! };
		})
		.toSorted((a, b) => a.cost - b.cost);
	let best: { readonly cost: number; readonly share: number } | undefined;
	for (const { box, cost: uncrossed, share } of places) {
		if (best && best.cost <= uncrossed) break;
		if (nearBoxes.some((other) => overlaps(box, other) && !encloses(other, box))) continue;
		const isCrossed = nearRuns.some((run) => isCrossedBy(box, run));
		const cost = uncrossed + (isCrossed ? COST.crossedLine : 0);
		if (!best || cost < best.cost) best = { cost, share };
	}
	return best?.share;
}

function looseLabels(
	elements: readonly ExcalidrawElement[],
	drawn: ReadonlyMap<string, DrawnElement>,
): readonly LooseLabel[] {
	const held = new Set(elements.map(({ containerId }) => containerId));
	return elements.flatMap(({ id, originalText }) => {
		const label = drawn.get(id);
		if (label?.type !== "text" || label.containerId || !id.endsWith(":label")) return [];
		const arrow = drawn.get(id.slice(0, -":label".length));
		if (!arrow || !isArrow(arrow) || arrow.angle || held.has(arrow.id)) return [];
		const typed = typeof originalText === "string" ? originalText : (label.text ?? "");
		return [{ arrow, label, size: nativeSize(label, typed, arrow) }];
	});
}

/**
 * Binds each label drawn beside an arrow to it, for a drawing that leaves Sketchi. Excalidraw moves
 * only a bound label with its arrow. It draws the label at `labelPosition` on the line, so the
 * label's own place can stay the one Sketchi reads back.
 */
export function withNativeArrowLabels<
	Scene extends { readonly elements: readonly ExcalidrawElement[] },
>(scene: Scene): Scene {
	const drawn = new Map(
		scene.elements.flatMap((element) =>
			isDrawnElement(element) ? [[element.id, element] as const] : [],
		),
	);
	const loose = looseLabels(scene.elements, drawn);
	if (loose.length === 0) return scene;
	const looseIds = new Set(loose.map(({ label }) => label.id));
	const taken: Bounds[] = [];
	const runs: Run[] = [];
	for (const element of drawn.values()) {
		if (COVERABLE.has(element.type) && !looseIds.has(element.id))
			taken.push(elementBounds(element));
		if (isArrow(element)) runs.push(...runsOf(element));
	}
	const positions = new Map<string, number>();
	const labels = new Map<string, string>();
	for (const candidate of loose) {
		const { arrow, label, size } = candidate;
		const position = clearestShare(candidate, taken, runs);
		if (position === undefined) {
			taken.push(elementBounds(label));
			continue;
		}
		taken.push(boundsAt(lineLabelCenter(arrow, position), size));
		positions.set(label.id, position);
		labels.set(arrow.id, label.id);
	}
	return {
		...scene,
		elements: scene.elements.map((element) => {
			const labelPosition = positions.get(element.id);
			if (labelPosition !== undefined)
				return {
					...element,
					autoResize: true,
					containerId: element.id.slice(0, -":label".length),
					labelPosition,
				};
			const labelId = labels.get(element.id);
			if (labelId === undefined) return element;
			const bound = drawn.get(element.id)?.boundElements ?? [];
			return {
				...element,
				boundElements: [...bound.filter(({ id }) => id !== labelId), { id: labelId, type: "text" }],
			};
		}),
	};
}
