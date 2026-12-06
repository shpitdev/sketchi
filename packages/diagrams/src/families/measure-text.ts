import { estimateTextWidth } from "@sketchi/drawing";

/** The line height `measure` assumes, shared by the chart, gantt and quadrant renderers. */
export const LINE_HEIGHT = 1.35;

export interface Measured {
	readonly text: string;
	readonly width: number;
	readonly height: number;
}

/** The box `text` takes at `fontSize`, as written: no wrapping. */
export function measure(text: string, fontSize: number): Measured {
	return {
		text,
		width: Math.ceil(estimateTextWidth(text, fontSize)),
		height: Math.ceil(text.split("\n").length * fontSize * LINE_HEIGHT),
	};
}
