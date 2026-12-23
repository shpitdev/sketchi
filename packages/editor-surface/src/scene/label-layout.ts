import {
	boundLabelWidth,
	canvasBoundTextBox,
	canvasBoundTextInset,
	type CanvasPoint,
	type CanvasShapeElement,
	estimateTextWidth,
	wrapTextToWidth,
} from "@sketchi/drawing";

import {
	type Box,
	boxOf,
	composedShapeOf,
	type DrawingScene,
	isNodeIcon,
	numberOr,
	ownerOf,
	type SceneElement,
	stringOr,
	unionOf,
} from "./scene-elements";

const DEFAULT_FONT_SIZE = 20;
const DEFAULT_LINE_HEIGHT = 1.25;
const LABEL_MARGIN = 24;
const LABEL_HEADROOM = 18;
const ICON_GAP = 4;
export const MINIMUM_SIDE = 32;

export const fontSizeOf = (text: SceneElement) => numberOr(text["fontSize"], DEFAULT_FONT_SIZE);
export const shownText = (text: SceneElement) => stringOr(text["text"], "");
/** What was typed, before wrapping added line breaks. */
export const typedText = (text: SceneElement) => stringOr(text["originalText"], shownText(text));

export function textSize(text: SceneElement, words: string) {
	const fontSize = fontSizeOf(text);
	const lineHeight = numberOr(text["lineHeight"], DEFAULT_LINE_HEIGHT);
	return {
		height: Math.ceil(words.split("\n").length * fontSize * lineHeight),
		width: Math.max(1, Math.ceil(estimateTextWidth(words, fontSize))),
	};
}

/** Wraps each line but keeps its indentation, which wrapping between words would drop. */
export const wrappedWords = (words: string, maxWidth: number, fontSize: number): string =>
	words
		.split("\n")
		.map((line) => {
			const [indent] = /^[ \t]*/u.exec(line)!;
			const room = indent === "" ? maxWidth : maxWidth - estimateTextWidth(indent, fontSize);
			const text = line.slice(indent.length);
			return indent + wrapTextToWidth(text, Math.max(fontSize, room), fontSize);
		})
		.join("\n");

const HOLD = { bottom: 1, center: 0.5, left: 0, middle: 0.5, right: 1, top: 0 } as const;
const isHold = (value: unknown): value is keyof typeof HOLD =>
	typeof value === "string" && Object.hasOwn(HOLD, value);
/** Which part of a text stays in place as it grows: 0 its left, 0.5 its middle, 1 its right. */
export const holdAcross = (text: SceneElement) =>
	isHold(text["textAlign"]) ? HOLD[text["textAlign"]] : 0;
const holdDown = (text: SceneElement) =>
	isHold(text["verticalAlign"]) ? HOLD[text["verticalAlign"]] : 0.5;

function labelShape(container: SceneElement): CanvasShapeElement["shape"] {
	const composed = composedShapeOf(container);
	if (composed) return composed;
	return container.type === "ellipse" || container.type === "diamond"
		? container.type
		: "rectangle";
}

export const iconsOf = (scene: DrawingScene, owner: SceneElement) =>
	scene.elements.filter((element) => isNodeIcon(element) && ownerOf(scene, element) === owner.id);

function iconBand(scene: DrawingScene, container: SceneElement): number {
	const box = unionOf(iconsOf(scene, container).map(boxOf));
	return box ? box.height + ICON_GAP * 2 : 0;
}

/** Where Excalidraw puts a label of this size inside its shape. */
function labelCorner(
	container: SceneElement,
	box: Box,
	label: SceneElement,
	size: { readonly height: number; readonly width: number },
): CanvasPoint {
	const shape = { height: box.height, shape: labelShape(container), width: box.width };
	const [inset, inside] = [canvasBoundTextInset(shape), canvasBoundTextBox(shape)];
	return {
		x: box.x + inset.x + (inside.width - size.width) * holdAcross(label),
		y: box.y + inset.y + (inside.height - size.height) * holdDown(label),
	};
}

/** Where a label goes once its shape is `box`, kept as far off Excalidraw's own place as it was. */
export function labelPlace(
	container: SceneElement,
	box: Box,
	label: SceneElement,
	size: { readonly height: number; readonly width: number },
): CanvasPoint {
	const before = boxOf(label);
	const was = labelCorner(container, boxOf(container), label, before);
	const now = labelCorner(container, box, label, size);
	return { x: now.x + before.x - was.x, y: now.y + before.y - was.y };
}

export interface FittedLabel {
	readonly height: number;
	readonly label: { readonly height: number; readonly text: string; readonly width: number };
	readonly width: number;
}

/** Whole pixels for a side that changed; a side left alone keeps its exact size. */
const settled = (size: number, before: number) =>
	Math.abs(size - before) < 0.01 ? before : Math.round(size);

/** The smallest shape at least `size` that holds its label; at the same width its wrapping stays. */
export function fittedLabel(
	scene: DrawingScene,
	container: SceneElement,
	label: SceneElement,
	words: string,
	size: { readonly height: number; readonly width: number },
): FittedLabel {
	const box = boxOf(container);
	const fontSize = fontSizeOf(label);
	const shape = labelShape(container);
	const band = iconBand(scene, container);
	const spare = band > 0 || composedShapeOf(container) ? 0 : fontSize;
	const insideOf = (width: number, height: number) => canvasBoundTextBox({ shape, height, width });
	let width = Math.max(Math.min(MINIMUM_SIDE, box.width), settled(size.width, box.width));
	const keepsWrapping = width === box.width && words === typedText(label);
	const room = () =>
		Math.max(fontSize, Math.min(insideOf(width, width).width + spare, width - LABEL_MARGIN));
	let text = keepsWrapping ? shownText(label) : wrappedWords(words, room(), fontSize);
	while (!keepsWrapping && estimateTextWidth(text, fontSize) > room()) {
		width += 4;
		text = wrappedWords(words, room(), fontSize);
	}
	const measured = keepsWrapping ? boxOf(label) : textSize(label, text);
	let height = settled(size.height, box.height);
	// A shape that already held this label more tightly is left as tight as it was.
	if (!keepsWrapping || height < box.height) {
		height = Math.max(height, measured.height + LABEL_HEADROOM);
		while (insideOf(width, height).height < measured.height + band) height += 1;
		if (keepsWrapping) height = Math.min(height, box.height);
	}
	return {
		height,
		label: {
			height: measured.height,
			text,
			width: keepsWrapping ? measured.width : boundLabelWidth(text, fontSize, room()),
		},
		width,
	};
}
