import { type ChartDiagram } from "../document";
import { type Measured } from "../../measure-text";
import { LEGEND_FONT, MIN_PLOT_WIDTH, TITLE_FONT } from "./chart-metrics";
import { type Box, marksBounds, type MarkSheet } from "./placed-marks";
import { placeMarker } from "./series-markers";
import { wrapped } from "./text-wrap";

export type LegendKey = "bar" | "line";

interface LegendItem {
	readonly index: number;
	readonly text: Measured;
	readonly keyWidth: number;
	readonly width: number;
}

function legendRows(diagram: ChartDiagram, legend: LegendKey, width: number): LegendItem[][] {
	const items = diagram.series.map((series, index) => {
		const text = wrapped(series.name ?? `Series ${index + 1}`, 200, LEGEND_FONT);
		const keyWidth = legend === "line" ? 26 : 12;
		return { index, text, keyWidth, width: keyWidth + 6 + text.width };
	});
	const rows: LegendItem[][] = [[]];
	let rowWidth = 0;
	for (const item of items) {
		const row = rows.at(-1)!;
		if (row.length && rowWidth + 18 + item.width > width) {
			rows.push([item]);
			rowWidth = item.width;
		} else {
			rowWidth += (row.length ? 18 : 0) + item.width;
			row.push(item);
		}
	}
	return rows;
}

function placeLegendItem(
	sheet: MarkSheet,
	legend: LegendKey,
	item: LegendItem,
	left: number,
	centerY: number,
): void {
	const groupId = `chart:legend:${item.index}`;
	if (legend === "line") {
		sheet.line(
			`chart:legend:${item.index}:line`,
			{ x: left, y: centerY },
			{ x: left + item.keyWidth, y: centerY },
			"series",
			{ series: item.index, groupId },
		);
		placeMarker(
			sheet,
			`chart:key:${item.index}`,
			item.index,
			left + item.keyWidth / 2,
			centerY,
			item.text.text,
			groupId,
		);
	} else {
		sheet.shape(
			`chart:key:${item.index}`,
			"rectangle",
			{ x: left, y: centerY - 6, width: 12, height: 12 },
			item.text.text,
			{ role: "legend-key", series: item.index, groupId },
		);
	}
	sheet.text(
		`chart:legend:${item.index}:label`,
		item.text,
		left + item.keyWidth + 6,
		centerY - item.text.height / 2,
		LEGEND_FONT,
		"ink",
		"left",
		groupId,
	);
}

function placeLegend(
	sheet: MarkSheet,
	diagram: ChartDiagram,
	legend: LegendKey,
	content: Box,
	width: number,
	bottom: number,
): number {
	const rows = legendRows(diagram, legend, width);
	const rowHeights = rows.map((row) => Math.max(...row.map((item) => item.text.height)));
	let top = bottom - rowHeights.reduce((sum, height) => sum + height, 0) - (rows.length - 1) * 6;
	const legendTop = top;
	rows.forEach((row, rowIndex) => {
		const height = rowHeights[rowIndex]!;
		const centerY = top + height / 2;
		let left = content.left;
		for (const item of row) {
			placeLegendItem(sheet, legend, item, left, centerY);
			left += item.width + 18;
		}
		top += height + 6;
	});
	return legendTop;
}

/** Title, then a legend row for multi-series charts, left-aligned above the plot. */
export function placeHeader(
	sheet: MarkSheet,
	diagram: ChartDiagram,
	legend: LegendKey | undefined,
): void {
	const content = marksBounds(sheet.marks);
	const width = Math.max(content.right - content.left, MIN_PLOT_WIDTH);
	let bottom = content.top - 16;
	if (legend && diagram.series.length > 1)
		bottom = placeLegend(sheet, diagram, legend, content, width, bottom) - 12;
	// A lone series has no legend; its name shows under the title unless a title already says it.
	const lone = diagram.series.length === 1 ? diagram.series[0]?.name : undefined;
	const said = (text: string | undefined) =>
		text?.toLowerCase().includes(lone!.toLowerCase()) === true;
	if (lone && !said(diagram.title) && !said(diagram.valueAxisTitle)) {
		const subtitle = wrapped(lone, Math.max(width, 360), LEGEND_FONT);
		sheet.text(
			"chart:subtitle",
			subtitle,
			content.left,
			bottom - subtitle.height,
			LEGEND_FONT,
			"muted",
			"left",
		);
		bottom -= subtitle.height + 6;
	}
	const title = wrapped(diagram.title, Math.max(width, 360), TITLE_FONT);
	sheet.text("chart:title", title, content.left, bottom - title.height, TITLE_FONT, "ink", "left");
}
