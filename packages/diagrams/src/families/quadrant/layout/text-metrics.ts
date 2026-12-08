import { estimateTextWidth, wrapTextToWidth } from "@sketchi/drawing";
import { measure, type Measured } from "../../measure-text";

export const NAME_FONT = 16;
export const LABEL_FONT = 14;
export const CROWDED_LABEL_FONT = 12;
export const END_FONT = 13;

export const LABEL_WIDTH = 150;
export const END_LABEL_WIDTH = 170;
export const END_LABEL_GAP = 16;

export function wrapped(text: string, width: number, fontSize: number): Measured {
	const widest = Math.max(
		...text.split(/\s+/u).map((word) => Math.ceil(estimateTextWidth(word, fontSize))),
	);
	return measure(wrapTextToWidth(text, Math.max(width, widest) + 1, fontSize), fontSize);
}

export function widestWord(text: string, fontSize: number): number {
	return Math.max(
		...text.split(/\s+/u).map((word) => Math.ceil(estimateTextWidth(word, fontSize))),
	);
}
