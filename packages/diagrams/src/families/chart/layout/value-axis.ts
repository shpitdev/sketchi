import { type ChartDiagram } from "../document";
import { measure, type Measured } from "../../measure-text";
import { AXIS_TITLE_FONT, TICK_FONT } from "./chart-metrics";
import { type MarkSheet } from "./placed-marks";
import { wrapped } from "./text-wrap";
import { extendScale, formatTick, niceScale, type UnitParts, type ValueScale } from "./value-scale";

export interface ValueAxis {
	readonly scale: ValueScale;
	readonly labels: readonly Measured[];
}

export function valueAxis(scale: ValueScale, parts: UnitParts): ValueAxis {
	return {
		scale,
		labels: scale.ticks.map((tick) => measure(formatTick(tick, scale, parts), TICK_FONT)),
	};
}

export function widestTick(axis: ValueAxis): number {
	return Math.max(...axis.labels.map((label) => label.width));
}

/** Grow the scale a step wherever a value label would leave the plot. */
export function scaleWithRoom(
	domain: { low: number; high: number },
	extentPx: number,
	needAbove: (scale: ValueScale, perUnit: number) => boolean,
	needBelow: (scale: ValueScale, perUnit: number) => boolean,
	target = 5,
): ValueScale {
	let scale = niceScale(domain.low, domain.high, target);
	for (let attempt = 0; attempt < 2; attempt += 1) {
		const perUnit = extentPx / (scale.max - scale.min);
		const above = needAbove(scale, perUnit);
		const below = needBelow(scale, perUnit);
		if (!above && !below) break;
		scale = extendScale(scale, below, above);
	}
	return scale;
}

export function placeLeftValueGrid(
	sheet: MarkSheet,
	axis: ValueAxis,
	yOf: (value: number) => number,
	plotRight: number,
): void {
	axis.scale.ticks.forEach((tick, index) => {
		const y = yOf(tick);
		const label = axis.labels[index]!;
		sheet.line(`chart:grid:${index}`, { x: 0, y }, { x: plotRight, y }, "grid");
		sheet.text(
			`chart:tick:${index}`,
			label,
			-8 - label.width,
			y - label.height / 2,
			TICK_FONT,
			"muted",
			"right",
		);
	});
}

export function placeLeftValueAxisTitle(
	sheet: MarkSheet,
	diagram: ChartDiagram,
	axis: ValueAxis,
	plotRight: number,
): void {
	if (!diagram.valueAxisTitle) return;
	const tickWidth = widestTick(axis);
	const title = wrapped(
		diagram.valueAxisTitle,
		Math.max(plotRight + tickWidth, 200),
		AXIS_TITLE_FONT,
	);
	const topTick = axis.labels[axis.labels.length - 1]!;
	sheet.text(
		"chart:value-axis-title",
		title,
		-8 - tickWidth,
		-topTick.height / 2 - 8 - title.height,
		AXIS_TITLE_FONT,
		"muted",
		"left",
	);
}

export function placeBottomCategoryAxisTitle(
	sheet: MarkSheet,
	diagram: ChartDiagram,
	plotRight: number,
	labelsBottom: number,
): void {
	if (!diagram.categoryAxisTitle) return;
	const title = wrapped(diagram.categoryAxisTitle, Math.max(plotRight, 200), AXIS_TITLE_FONT);
	sheet.text(
		"chart:category-axis-title",
		title,
		(plotRight - title.width) / 2,
		labelsBottom + 12,
		AXIS_TITLE_FONT,
		"muted",
	);
}
