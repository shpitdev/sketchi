import type { CanvasPoint } from "@sketchi/drawing";
import { lineLabelCenter, linePath, pointsAlong, shareNearest } from "@sketchi/drawing/svg";
import { Predicate } from "effect";

import { fontSizeOf, textSize, typedText, wrappedWords } from "./label-layout";
import {
	angleOf,
	boundElementsOf,
	type Box,
	boxAround,
	boxOf,
	changed,
	containerIdOf,
	drawnBoxOf,
	type DrawingScene,
	elementById,
	isArrow,
	isBox,
	isText,
	localPointsOf,
	middleOfBox,
	numberOr,
	ownerOf,
	replaced,
	routeOf,
	type SceneElement,
	shifted,
} from "./scene-elements";

/** Excalidraw wraps an arrow's label to this share of the arrow, or to this many letters if wider. */
const NATIVE_WRAP = { arrowShare: 0.7, letters: 11 } as const;
const STEP = 4;
const MOST_PLACES = 240;
const SETTLED = 0.5;
const ROOM = { arrowhead: 32, bend: 12 } as const;
const SHARP_TURN = Math.PI / 6;
const COST = { crossedLine: 2_000, tightness: 20 } as const;

type Size = Pick<Box, "height" | "width">;

const boxAt = ({ x, y }: CanvasPoint, { height, width }: Size): Box => ({
	height,
	width,
	x: x - width / 2,
	y: y - height / 2,
});

const overlaps = (a: Box, b: Box) =>
	a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const encloses = (outer: Box, inner: Box) =>
	outer.x <= inner.x &&
	outer.y <= inner.y &&
	outer.x + outer.width >= inner.x + inner.width &&
	outer.y + outer.height >= inner.y + inner.height;

const gapTo = (box: Box, { x, y }: CanvasPoint) =>
	Math.hypot(
		Math.max(box.x - x, 0, x - box.x - box.width),
		Math.max(box.y - y, 0, y - box.y - box.height),
	);

const lineOf = (arrow: SceneElement) => ({
	angle: angleOf(arrow),
	height: numberOr(arrow["height"], 0),
	points: localPointsOf(arrow),
	roundness: Predicate.isObject(arrow["roundness"]) ? { type: 2 } : null,
	width: numberOr(arrow["width"], 0),
	x: numberOr(arrow["x"], 0),
	y: numberOr(arrow["y"], 0),
});

/** The point Excalidraw centres an arrow's own label on, whatever place the label itself stores. */
export function nativeLabelCenter(arrow: SceneElement, label: SceneElement): CanvasPoint {
	const position = label["labelPosition"];
	const [x, y] = lineLabelCenter(
		lineOf(arrow),
		Predicate.isNumber(position) && Number.isFinite(position) ? position : null,
	);
	return { x, y };
}

interface Run {
	readonly arrowId: string;
	readonly bounds: Box;
	readonly from: CanvasPoint;
	readonly to: CanvasPoint;
}

const drawnPath = (arrow: SceneElement): readonly CanvasPoint[] =>
	linePath(lineOf(arrow)).map(([x, y]) => ({ x, y }));

/** The straight pieces an arrow is drawn with. */
const runsOf = (arrow: SceneElement): readonly Run[] => {
	const path = drawnPath(arrow);
	return path.slice(1).map((to, index) => {
		const from = path[index]!;
		return { arrowId: arrow.id, bounds: boxAround([from, to])!, from, to };
	});
};

function isCrossedBy(box: Box, { bounds, from, to }: Run): boolean {
	if (!overlaps(box, bounds)) return false;
	const [dx, dy] = [to.x - from.x, to.y - from.y];
	const middle = middleOfBox(box);
	const offset = Math.abs(dx * (middle.y - from.y) - dy * (middle.x - from.x));
	return offset <= (Math.abs(dx) * box.height + Math.abs(dy) * box.width) / 2;
}

const lengthOf = (route: readonly CanvasPoint[]) =>
	route
		.slice(1)
		.reduce(
			(sum, { x, y }, index) => sum + Math.hypot(x - route[index]!.x, y - route[index]!.y),
			0,
		);

const sharpTurns = (route: readonly CanvasPoint[]) =>
	route.slice(1, -1).filter((turn, index) => {
		const [from, to] = [route[index]!, route[index + 2]!];
		const bend = Math.abs(
			Math.atan2(to.y - turn.y, to.x - turn.x) - Math.atan2(turn.y - from.y, turn.x - from.x),
		);
		return Math.min(bend, 2 * Math.PI - bend) > SHARP_TURN;
	});

/** The size Excalidraw gives a label once an arrow holds it. */
function nativeSize(label: SceneElement, arrow: SceneElement): Size {
	const fontSize = fontSizeOf(label);
	const room = Math.max(
		NATIVE_WRAP.letters * fontSize,
		NATIVE_WRAP.arrowShare * Math.abs(numberOr(arrow["width"], 0)),
	);
	return textSize(label, wrappedWords(typedText(label), room, fontSize));
}

/** The share of its arrow at which a label reads best, or undefined where it would hide something. */
function clearestShare(
	label: SceneElement,
	arrow: SceneElement,
	boxes: readonly Box[],
	runs: readonly Run[],
): number | undefined {
	const route = routeOf(arrow);
	const path = linePath(lineOf(arrow));
	const size = nativeSize(label, arrow);
	const { height, width, x: left, y: top } = boxAround(drawnPath(arrow))!;
	const reach: Box = {
		height: height + size.height,
		width: width + size.width,
		x: left - size.width / 2,
		y: top - size.height / 2,
	};
	const nearBoxes = boxes.filter((box) => overlaps(reach, box));
	const nearRuns = runs.filter(
		({ arrowId, bounds }) => arrowId !== arrow.id && overlaps(reach, bounds),
	);
	const drawnAt = middleOfBox(boxOf(label));
	const [start, end] = [route[0]!, route.at(-1)!];
	const bends = [start, ...sharpTurns(route)];
	const steps = Math.min(MOST_PLACES, Math.max(2, Math.ceil(lengthOf(route) / STEP)));
	const shares = Array.from({ length: steps + 1 }, (_, step) => step / steps);
	const places = pointsAlong(path, shares)
		.map(([x, y], step) => {
			const box = boxAt({ x, y }, size);
			const tightness =
				Math.max(0, ROOM.arrowhead - gapTo(box, end)) +
				bends.reduce((sum, bend) => sum + Math.max(0, ROOM.bend - gapTo(box, bend)), 0);
			const cost = tightness * COST.tightness + Math.hypot(x - drawnAt.x, y - drawnAt.y);
			return { box, cost, share: shares[step]! };
		})
		.toSorted((a, b) => a.cost - b.cost);
	let best: { cost: number; share: number } | undefined;
	for (const { box, cost: uncrossed, share } of places) {
		if (best && best.cost <= uncrossed) break;
		if (nearBoxes.some((other) => overlaps(box, other) && !encloses(other, box))) continue;
		const isCrossed = nearRuns.some((run) => isCrossedBy(box, run));
		const cost = uncrossed + (isCrossed ? COST.crossedLine : 0);
		if (!best || cost < best.cost) best = { cost, share };
	}
	return best?.share;
}

/**
 * Binds each label drawn beside an arrow to it. Excalidraw renames what is pasted, so the ids that
 * tie the two together here are lost, and it moves only a bound label with its arrow. It draws the
 * label at `labelPosition` on the line, so the label's own place can stay the one Sketchi reads back.
 */
export function withNativeArrowLabels(scene: DrawingScene): DrawingScene {
	const labelled = new Set(
		scene.elements.flatMap((element) => (isText(element) ? [containerIdOf(element)] : [])),
	);
	const loose = scene.elements.flatMap((label) => {
		const arrow = elementById(scene, ownerOf(scene, label) ?? "");
		const isLoose =
			isText(label) &&
			containerIdOf(label) === undefined &&
			arrow !== undefined &&
			isArrow(arrow) &&
			angleOf(arrow) === 0 &&
			routeOf(arrow).length > 1 &&
			!labelled.has(arrow.id);
		return isLoose ? [{ arrow, label }] : [];
	});
	if (loose.length === 0) return scene;
	const looseIds = new Set(loose.map(({ label }) => label.id));
	const boxes = scene.elements.flatMap((element) =>
		(isBox(element) || isText(element)) && !looseIds.has(element.id) ? [drawnBoxOf(element)] : [],
	);
	const runs = scene.elements.flatMap((element) => (isArrow(element) ? runsOf(element) : []));
	const bound = new Map<string, SceneElement>();
	for (const { arrow, label } of loose) {
		const labelPosition = clearestShare(label, arrow, boxes, runs);
		if (labelPosition === undefined) {
			boxes.push(drawnBoxOf(label));
			continue;
		}
		const held = { ...label, autoResize: true, containerId: arrow.id, labelPosition };
		boxes.push(boxAt(nativeLabelCenter(arrow, held), nativeSize(label, arrow)));
		bound.set(label.id, held);
		bound.set(arrow.id, {
			...arrow,
			boundElements: [
				...boundElementsOf(arrow).filter(({ id }) => id !== label.id),
				{ id: label.id, type: "text" },
			],
		});
	}
	return { ...scene, elements: scene.elements.map((element) => bound.get(element.id) ?? element) };
}

const slidingArrow = (scene: DrawingScene, label: SceneElement): SceneElement | undefined => {
	const arrow = elementById(scene, containerIdOf(label) ?? "");
	const slides = isText(label) && "labelPosition" in label;
	return slides && arrow && isArrow(arrow) && routeOf(arrow).length > 1 ? arrow : undefined;
};

/** Moves a label; one that Excalidraw slides along its arrow goes to the arrow's nearest point. */
export function movedLabel(
	scene: DrawingScene,
	label: SceneElement,
	delta: CanvasPoint,
): SceneElement {
	const arrow = slidingArrow(scene, label);
	if (!arrow) return shifted(label, delta);
	const { height, width, x, y } = boxOf(label);
	const wanted = middleOfBox({ height, width, x: x + delta.x, y: y + delta.y });
	const labelPosition = shareNearest(linePath(lineOf(arrow)), [wanted.x, wanted.y]);
	const center = nativeLabelCenter(arrow, { ...label, labelPosition });
	return changed(label, { labelPosition, x: center.x - width / 2, y: center.y - height / 2 });
}

/**
 * Reads arrow labels as whoever wrote them drew them. A pasted label still named after its arrow was
 * bound by `withNativeArrowLabels` and goes back beside it. Excalidraw leaves a label's stored
 * place behind when its arrow moves, so any other label it wrote goes where it draws it.
 */
export function withReadArrowLabels(scene: DrawingScene, isPasted: boolean): DrawingScene {
	const loosened = new Map<string, string>();
	const read = replaced(scene, (label) => {
		const arrow = slidingArrow(scene, label);
		if (!arrow) return label;
		const { labelPosition, ...drawn } = label;
		if (isPasted && label.id === `${arrow.id}:label` && Predicate.isNumber(labelPosition)) {
			loosened.set(arrow.id, label.id);
			return { ...drawn, id: label.id, type: label.type, autoResize: false, containerId: null };
		}
		const [from, to] = [middleOfBox(boxOf(label)), nativeLabelCenter(arrow, label)];
		return Math.hypot(to.x - from.x, to.y - from.y) < SETTLED
			? label
			: shifted(label, { x: to.x - from.x, y: to.y - from.y });
	});
	return replaced(read, (arrow) => {
		const labelId = loosened.get(arrow.id);
		if (labelId === undefined) return arrow;
		const listed = boundElementsOf(arrow).filter(({ id }) => id !== labelId);
		return { ...arrow, boundElements: listed.length === 0 ? null : listed };
	});
}
