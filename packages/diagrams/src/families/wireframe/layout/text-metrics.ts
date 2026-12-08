import { estimateTextWidth, wrapTextToWidth } from "@sketchi/drawing";
import { LINE_HEIGHT } from "./device-metrics";

export interface Wrapped {
	readonly text: string;
	readonly width: number;
	readonly height: number;
	readonly lines: number;
}

export const textHeight = (lines: number, fontSize: number) =>
	Math.ceil(lines * fontSize * LINE_HEIGHT);

export function wrap(text: string, maxWidth: number, fontSize: number): Wrapped {
	const wrapped = wrapTextToWidth(text, Math.max(1, Math.floor(maxWidth)), fontSize);
	const lines = wrapped.split("\n").length;
	return {
		text: wrapped,
		width: Math.ceil(estimateTextWidth(wrapped, fontSize)),
		height: textHeight(lines, fontSize),
		lines,
	};
}

/** The widest word, which no wrap can break. */
export function longestWord(text: string | undefined, fontSize: number): number {
	if (!text) return 0;
	return Math.ceil(
		Math.max(0, ...text.split(/\s+/u).map((word) => estimateTextWidth(word, fontSize))),
	);
}

export const lineWidth = (text: string | undefined, fontSize: number) =>
	text ? Math.ceil(estimateTextWidth(text, fontSize)) : 0;
