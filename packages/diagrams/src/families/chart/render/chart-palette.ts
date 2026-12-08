import { CHART_SERIES_COLORS, SKETCHI_DIAGRAM_PALETTE } from "@sketchi/drawing";
import { type ChartDiagram } from "../document";

export const INK = SKETCHI_DIAGRAM_PALETTE.ink;
export const MUTED_INK = SKETCHI_DIAGRAM_PALETTE.muted;
export const GRID_COLOR = "#e6dfd2";
export const BASELINE_COLOR = "#8c826f";

/** Relative luminance, for choosing ink or white text on a fill. */
function luminance(hex: string): number {
	const channel = (offset: number) => {
		const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
		return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(a: number, b: number): number {
	return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** Ink or white, whichever contrasts more with the fill. */
export function textOn(fill: string): string {
	const background = luminance(fill);
	return contrast(background, luminance(INK)) >= contrast(background, 1) ? INK : "#ffffff";
}

/**
 * One color per series, or per slice for a pie. Every adjacent pair stays apart for common
 * color-vision deficiencies on the card surface; series also carry a legend, direct labels or
 * marker shapes, so color never works alone. Seven slices skip violet, which sits too close to
 * blue at the seam.
 */
export function chartColors(diagram: ChartDiagram): string[] {
	const pie = diagram.kind === "pie";
	const count = pie ? diagram.series[0]!.values.length : diagram.series.length;
	const colors: string[] = [...CHART_SERIES_COLORS.slice(0, count)];
	if (pie && count === 7) colors[6] = CHART_SERIES_COLORS[7];
	return colors;
}
