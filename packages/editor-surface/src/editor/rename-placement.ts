import { estimateTextWidth } from "@sketchi/drawing";

import { wrappedWords } from "../scene/label-layout";
import type { Box } from "../scene/scene-elements";
import type { FitMargin } from "./camera";
import type { Viewport } from "./editor-model";

const LEAST_WIDTH = 96;
const LEAST_EMS = 6;
const MOST_EMS = 16;
const LINE_HEIGHT = 1.35;
const FRAME = 16;
const ROOM_BELOW = 14;
const SMALLER = 0.9;

export interface RenamePlacement {
	readonly fontSize: number;
	readonly height: number;
	readonly left: number;
	readonly mostHeight: number;
	readonly top: number;
	readonly width: number;
}

export interface Renamed {
	/** On screen, from the canvas's corner. */
	readonly box: Box;
	readonly fontSize: number;
	readonly growsWithText: boolean;
	readonly smallestFontSize: number;
	readonly text: string;
}

function sizeAt(
	{ box, growsWithText, text }: Renamed,
	fontSize: number,
	most: { readonly height: number; readonly width: number },
) {
	const spare = FRAME + fontSize / 2;
	const longestWord = estimateTextWidth(wrappedWords(text, fontSize, fontSize), fontSize);
	const wholeLines = growsWithText
		? Math.min(estimateTextWidth(text, fontSize), MOST_EMS * fontSize)
		: 0;
	const wanted = Math.max(
		LEAST_WIDTH,
		LEAST_EMS * fontSize,
		box.width,
		Math.max(longestWord, wholeLines) + spare,
	);
	const width = Math.min(most.width, wanted);
	const lines = wrappedWords(text, width - spare, fontSize).split("\n").length;
	const needed = lines * fontSize * LINE_HEIGHT + ROOM_BELOW;
	return {
		fits: longestWord + spare <= most.width && needed <= most.height,
		height: Math.min(most.height, Math.max(box.height, needed)),
		width,
	};
}

const within = (from: number, low: number, high: number) => Math.max(low, Math.min(from, high));

/** Where the field for typing a label goes, so that all its words show between the toolbars. */
export function renamePlacement(
	renamed: Renamed,
	viewport: Viewport,
	{ bottom, side, top }: FitMargin,
): RenamePlacement {
	const { box, smallestFontSize } = renamed;
	const most = {
		height: Math.max(smallestFontSize * LINE_HEIGHT + ROOM_BELOW, viewport.height - top - bottom),
		width: Math.max(LEAST_WIDTH, viewport.width - 2 * side),
	};
	let fontSize = Math.max(smallestFontSize, renamed.fontSize);
	let size = sizeAt(renamed, fontSize, most);
	while (!size.fits && fontSize > smallestFontSize) {
		fontSize = Math.max(smallestFontSize, fontSize * SMALLER);
		size = sizeAt(renamed, fontSize, most);
	}
	const { height, width } = size;
	const placedTop = within(box.y + (box.height - height) / 2, top, top + most.height - height);
	return {
		fontSize,
		height,
		left: within(box.x + (box.width - width) / 2, side, side + most.width - width),
		mostHeight: top + most.height - placedTop,
		top: placedTop,
		width,
	};
}
