import { measure } from "../../measure-text";
import { GANTT_BAND_FONT_SIZE, GANTT_TICK_FONT_SIZE, ganttBandLabels } from "./date-axis";
import {
	HEADER_ROW_HEIGHT,
	TITLE_FONT,
	TITLE_GAP,
	TODAY_ROW_HEIGHT,
	wrapped,
	xOf,
	type Chart,
} from "./chart-plan";
import type { ChartPlacer } from "./placed-items";

const TODAY_FONT = 12;

/** The date axis above the rows, or below a tall chart when the budget allows. */
export function placeAxis(placer: ChartPlacer, chart: Chart, side: "top" | "bottom"): void {
	const { axis, rowsTop, rowsBottom } = chart;
	const suffix = side === "top" ? "" : "-bottom";
	const tickTop = side === "top" ? rowsTop - HEADER_ROW_HEIGHT : rowsBottom;
	const bandTop = side === "top" ? tickTop - HEADER_ROW_HEIGHT : tickTop + HEADER_ROW_HEIGHT;
	axis.cells.forEach((cell, index) => {
		const text = measure(cell.label, GANTT_TICK_FONT_SIZE);
		placer.text(
			`gantt:tick${suffix}:${index}`,
			"tick",
			text,
			(xOf(chart, cell.start) + xOf(chart, cell.end)) / 2 - text.width / 2,
			tickTop + (HEADER_ROW_HEIGHT - text.height) / 2,
			GANTT_TICK_FONT_SIZE,
			"center",
		);
	});
	axis.bands.forEach((band, index) => {
		const room = xOf(chart, band.end) - xOf(chart, band.start) - 8;
		const label = ganttBandLabels(band)
			.map((text) => measure(text, GANTT_BAND_FONT_SIZE))
			.find((text) => text.width <= room);
		if (label)
			placer.text(
				`gantt:band${suffix}:${index}`,
				"band",
				label,
				(xOf(chart, band.start) + xOf(chart, band.end)) / 2 - label.width / 2,
				bandTop + (HEADER_ROW_HEIGHT - label.height) / 2,
				GANTT_BAND_FONT_SIZE,
				"center",
			);
		if (index > 0)
			placer.line(`gantt:band-edge${suffix}:${index}`, "band-edge", [
				{ x: xOf(chart, band.start), y: bandTop + 3 },
				{ x: xOf(chart, band.start), y: bandTop + HEADER_ROW_HEIGHT - 3 },
			]);
	});
	placer.line(`gantt:axis${suffix}`, "axis", [
		{ x: xOf(chart, axis.start), y: side === "top" ? rowsTop : rowsBottom },
		{ x: chart.plotWidth, y: side === "top" ? rowsTop : rowsBottom },
	]);
}

/** Place an axis, and count the items it took. */
export function axisCount(placer: ChartPlacer, chart: Chart, side: "top" | "bottom"): number {
	const before = placer.items.length;
	placeAxis(placer, chart, side);
	return placer.items.length - before;
}

/** Today named above the axis, and the title above that. Returns where the header starts. */
export function placeTodayAndTitle(placer: ChartPlacer, chart: Chart): number {
	const { axis, todayX, plotWidth, columnLeft } = chart;
	let headerTop = chart.rowsTop - 2 * HEADER_ROW_HEIGHT;
	if (todayX !== undefined) {
		const caption = measure(chart.captions.today ?? "Today", TODAY_FONT);
		headerTop -= TODAY_ROW_HEIGHT;
		placer.text(
			"gantt:today-label",
			"today",
			caption,
			Math.min(
				Math.max(todayX - caption.width / 2, xOf(chart, axis.start)),
				Math.max(xOf(chart, axis.start), plotWidth - caption.width),
			),
			headerTop + (TODAY_ROW_HEIGHT - caption.height) / 2,
			TODAY_FONT,
			"center",
		);
	}
	const title = wrapped(chart.diagram.title, Math.max(plotWidth - columnLeft, 360), TITLE_FONT);
	placer.text(
		"gantt:title",
		"title",
		title,
		columnLeft,
		headerTop - TITLE_GAP - title.height,
		TITLE_FONT,
		"left",
	);
	return headerTop;
}
