import type { CanvasPoint } from "@sketchi/drawing";
import { lineLabelCenter, linePointAt } from "@sketchi/drawing/svg";
import { Predicate } from "effect";

import { fontSizeOf, textSize, typedText, wrappedWords } from "./label-layout";
import {
	angleOf,
	boundElementsOf,
	type Box,
	boxOf,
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

const pointAt = (arrow: SceneElement, share: number): CanvasPoint => {
	const [x, y] = linePointAt(lineOf(arrow), share);
	return { x, y };
};

/** The point Excalidraw centres an arrow's own label on, whatever place the label itself stores. */
export function nativeLabelCenter(arrow: SceneElement, label: SceneElement): CanvasPoint {
	const position = label["labelPosition"];
	const [x, y] = lineLabelCenter(
		lineOf(arrow),
		Predicate.isNumber(position) && Number.isFinite(position) ? position : null,
	);
	return { x, y };
}

/** Points a few pixels apart along an arrow, each with the share of the arrow before it. */
function pointsAlong(arrow: SceneElement): readonly { point: CanvasPoint; share: number }[] {
	const route = routeOf(arrow);
	const length = route
		.slice(1)
		.reduce(
			(sum, { x, y }, index) => sum + Math.hypot(x - route[index]!.x, y - route[index]!.y),
			0,
		);
	const steps = Math.max(2, Math.ceil(length / STEP));
	return Array.from({ length: steps + 1 }, (_, step) => ({
		point: pointAt(arrow, step / steps),
		share: step / steps,
	}));
}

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
	lines: readonly CanvasPoint[],
): number | undefined {
	const route = routeOf(arrow);
	const size = nativeSize(label, arrow);
	const drawnAt = middleOfBox(boxOf(label));
	const [start, end] = [route[0]!, route.at(-1)!];
	const bends = [start, ...sharpTurns(route)];
	let best: { cost: number; share: number } | undefined;
	for (const { point, share } of pointsAlong(arrow)) {
		const box = boxAt(point, size);
		if (boxes.some((other) => overlaps(box, other) && !encloses(other, box))) continue;
		const tightness =
			Math.max(0, ROOM.arrowhead - gapTo(box, end)) +
			bends.reduce((sum, bend) => sum + Math.max(0, ROOM.bend - gapTo(box, bend)), 0);
		const cost =
			(lines.some((other) => gapTo(box, other) === 0) ? COST.crossedLine : 0) +
			tightness * COST.tightness +
			Math.hypot(point.x - drawnAt.x, point.y - drawnAt.y);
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
	const lines = scene.elements.flatMap((element) =>
		isArrow(element) ? pointsAlong(element).map(({ point }) => ({ id: element.id, ...point })) : [],
	);
	const bound = new Map<string, SceneElement>();
	for (const { arrow, label } of loose) {
		const labelPosition = clearestShare(
			label,
			arrow,
			boxes,
			lines.filter(({ id }) => id !== arrow.id),
		);
		if (labelPosition === undefined) {
			boxes.push(drawnBoxOf(label));
			continue;
		}
		boxes.push(boxAt(pointAt(arrow, labelPosition), nativeSize(label, arrow)));
		bound.set(label.id, { ...label, autoResize: true, containerId: arrow.id, labelPosition });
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

/**
 * Reads arrow labels as whoever wrote them drew them. A pasted label still named after its arrow was
 * bound by `withNativeArrowLabels` and goes back beside it. Excalidraw leaves a label's stored
 * place behind when its arrow moves, so any other label it wrote goes where it draws it.
 */
export function withReadArrowLabels(scene: DrawingScene, isPasted: boolean): DrawingScene {
	return replaced(scene, (label) => {
		const arrow = elementById(scene, containerIdOf(label) ?? "");
		if (!isText(label) || !arrow || !isArrow(arrow) || !("labelPosition" in label)) return label;
		if (routeOf(arrow).length < 2) return label;
		const { labelPosition, ...drawn } = label;
		if (isPasted && label.id === `${arrow.id}:label` && Predicate.isNumber(labelPosition))
			return { ...drawn, id: label.id, type: label.type, autoResize: false, containerId: null };
		const [from, to] = [middleOfBox(boxOf(label)), nativeLabelCenter(arrow, label)];
		return Math.hypot(to.x - from.x, to.y - from.y) < SETTLED
			? label
			: shifted(label, { x: to.x - from.x, y: to.y - from.y });
	});
}
