import { wrapTextToWidth } from "@sketchi/drawing";
import { measure, type Measured } from "../../measure-text";
import { CATEGORY_FONT } from "./chart-metrics";

/** Wrap at word boundaries; words stay whole even when wider than the line. */
export function wrapped(text: string, width: number, fontSize: number): Measured {
	return measure(wrapTextToWidth(text, Math.max(1, width), fontSize), fontSize);
}

/** The smallest band (≥ `min`) that wraps every category to `lines` lines with whole words. */
export function bandForLabels(
	categories: readonly string[],
	min: number,
	lines: number,
	cap: number,
): number {
	let band = min;
	for (const category of categories) {
		const words = Math.max(
			...category.split(/\s+/u).map((word) => measure(word, CATEGORY_FONT).width),
		);
		let candidate = Math.max(band, words + 10);
		while (
			candidate < cap &&
			wrapped(category, candidate - 10, CATEGORY_FONT).text.split("\n").length > lines
		)
			candidate += 4;
		band = Math.max(band, candidate);
	}
	return band;
}
