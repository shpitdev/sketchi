import { type CanvasPoint as Point } from "@sketchi/drawing";
import { type ChartDiagram } from "../document";
import { measure, type Measured } from "../../measure-text";
import { CATEGORY_FONT, COLUMN_TARGET_WIDTH, MIN_PLOT_WIDTH, VALUE_FONT } from "./chart-metrics";
import { type Box, dataPointLabel, type MarkSheet, overlaps, seriesName } from "./placed-marks";
import { placeMarker } from "./series-markers";
import { bandForLabels, wrapped } from "./text-wrap";
import {
	placeBottomCategoryAxisTitle,
	placeLeftValueAxisTitle,
	placeLeftValueGrid,
	valueAxis,
	type ValueAxis,
} from "./value-axis";
import {
	extendScale,
	formatValue,
	niceScale,
	unitParts,
	valueDomain,
	type UnitParts,
	type ValueScale,
} from "./value-scale";

const LINE_PLOT_HEIGHT = 280;
const POINT_LABEL_LIMIT = 16;

interface Segment {
	readonly from: Point;
	readonly to: Point;
}

interface PointLabels {
	readonly scale: ValueScale;
	readonly boxes: Box[] | undefined;
}

interface LineFrame {
	readonly diagram: ChartDiagram;
	readonly parts: UnitParts;
	readonly band: number;
	readonly xOf: (index: number) => number;
	readonly yOf: (value: number) => number;
	readonly scale: ValueScale;
	readonly axis: ValueAxis;
	readonly valueLabels: readonly Measured[] | undefined;
	readonly labelBoxes: Box[] | undefined;
	/** Values that cannot sit on their points, one row per series. */
	readonly table: readonly (readonly Measured[])[] | undefined;
	readonly plotRight: number;
}

function segmentHitsBox(segment: Segment, box: Box): boolean {
	const { from, to } = segment;
	const inside = (point: Point) =>
		point.x > box.left && point.x < box.right && point.y > box.top && point.y < box.bottom;
	if (inside(from) || inside(to)) return true;
	const cross = (a: Point, b: Point, c: Point, d: Point) => {
		const orient = (p: Point, q: Point, r: Point) =>
			(q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
		const o1 = orient(a, b, c);
		const o2 = orient(a, b, d);
		const o3 = orient(c, d, a);
		const o4 = orient(c, d, b);
		return o1 * o2 < 0 && o3 * o4 < 0;
	};
	const corners = [
		{ x: box.left, y: box.top },
		{ x: box.right, y: box.top },
		{ x: box.right, y: box.bottom },
		{ x: box.left, y: box.bottom },
	];
	return corners.some((corner, index) => cross(from, to, corner, corners[(index + 1) % 4]!));
}

/** Diagonal spots clear the point's own marker; the far spots clear steep segments. */
function labelSpots(
	series: readonly number[],
	index: number,
	point: Point,
	label: Measured,
): Box[] {
	const before = series[index - 1];
	const after = series[index + 1];
	const value = series[index]!;
	const rising =
		(before === undefined || before <= value) && (after === undefined || after >= value);
	const falling =
		(before === undefined || before >= value) && (after === undefined || after <= value);
	const peak = (before === undefined || before <= value) && (after === undefined || after <= value);
	const w = label.width;
	const h = label.height;
	const at = (dx: number, dy: number): Box => ({
		left: point.x + dx - w / 2,
		top: point.y + dy - h / 2,
		right: point.x + dx + w / 2,
		bottom: point.y + dy + h / 2,
	});
	const above = at(0, -(10 + h / 2));
	const below = at(0, 10 + h / 2);
	const farAbove = at(0, -(22 + h / 2));
	const farBelow = at(0, 22 + h / 2);
	const aboveLeft = at(-(w / 2 + 10), -(4 + h / 2));
	const aboveRight = at(w / 2 + 10, -(4 + h / 2));
	const belowLeft = at(-(w / 2 + 10), 4 + h / 2);
	const belowRight = at(w / 2 + 10, 4 + h / 2);
	return peak
		? [above, aboveLeft, aboveRight, farAbove, below, farBelow]
		: rising && !falling
			? [aboveLeft, belowRight, above, below, farAbove, farBelow]
			: falling && !rising
				? [aboveRight, belowLeft, above, below, farAbove, farBelow]
				: [below, belowLeft, belowRight, farBelow, above, farAbove];
}

/** Place every point label clear of every line, marker and other label, or none. */
function placePointLabels(
	diagram: ChartDiagram,
	valueLabels: readonly Measured[],
	band: number,
	scale: ValueScale,
	top: number,
	bottom: number,
): Box[] | undefined {
	const n = diagram.categories.length;
	const xOf = (index: number) => band * (index + 0.5);
	const perUnit = LINE_PLOT_HEIGHT / (scale.max - scale.min);
	const yOf = (value: number) => (scale.max - value) * perUnit;
	const series = diagram.series[0]!.values;
	const points = series.map((value, index) => ({ x: xOf(index), y: yOf(value) }));
	const segments = diagram.series.flatMap((entry) =>
		entry.values.slice(1).map((value, index) => ({
			from: { x: xOf(index), y: yOf(entry.values[index]!) },
			to: { x: xOf(index + 1), y: yOf(value) },
		})),
	);
	// The zero baseline is a bold rule; labels keep clear of it like any line.
	if (scale.min < 0 && scale.max > 0)
		segments.push({ from: { x: 0, y: yOf(0) }, to: { x: band * n, y: yOf(0) } });
	const markers = points.map((point) => ({
		left: point.x - 7,
		top: point.y - 7,
		right: point.x + 7,
		bottom: point.y + 7,
	}));
	const placed: Box[] = [];
	for (const [index, point] of points.entries()) {
		const choice = labelSpots(series, index, point, valueLabels[index]!).find(
			(box) =>
				box.top >= top &&
				box.bottom <= bottom &&
				box.left >= 0 &&
				box.right <= band * n &&
				!segments.some((segment) =>
					segmentHitsBox(segment, {
						left: box.left - 2,
						top: box.top - 2,
						right: box.right + 2,
						bottom: box.bottom + 2,
					}),
				) &&
				!markers.some((marker) => overlaps(marker, box, 2)) &&
				!placed.some((other) => overlaps(other, box, 3)),
		);
		if (!choice) return undefined;
		placed.push(choice);
	}
	return placed;
}

/**
 * Each label takes its preferred clear spot; the scale grows a step wherever that spot
 * leaves the plot, rather than pushing a peak's label under its point.
 */
function scaleForPointLabels(
	diagram: ChartDiagram,
	valueLabels: readonly Measured[] | undefined,
	band: number,
): PointLabels {
	const height = LINE_PLOT_HEIGHT;
	const values = diagram.series.flatMap((series) => series.values);
	const domain = valueDomain(values, false);
	let scale = niceScale(domain.low, domain.high);
	let boxes: Box[] | undefined;
	for (let attempt = 0; attempt < 3 && valueLabels; attempt += 1) {
		const preferred = placePointLabels(diagram, valueLabels, band, scale, -Infinity, Infinity);
		if (!preferred) break;
		const above = preferred.some((box) => box.top < 0);
		const below = preferred.some((box) => box.bottom > height);
		if (!above && !below) {
			boxes = preferred;
			break;
		}
		if (attempt === 2) boxes = placePointLabels(diagram, valueLabels, band, scale, 0, height);
		else scale = extendScale(scale, below, above);
	}
	return { scale, boxes };
}

function lineFrame(diagram: ChartDiagram): LineFrame {
	const n = diagram.categories.length;
	const parts = unitParts(diagram.unit);
	// Every category is named: points spread until each name wraps to two lines.
	let band = bandForLabels(
		diagram.categories,
		Math.max(Math.min(COLUMN_TARGET_WIDTH / n, 120), 36, MIN_PLOT_WIDTH / n),
		2,
		400,
	);
	const valueLabels =
		diagram.series.length === 1 && n <= POINT_LABEL_LIMIT
			? diagram.series[0]!.values.map((value) => measure(formatValue(value, parts), VALUE_FONT))
			: undefined;
	const { scale, boxes: labelBoxes } = scaleForPointLabels(diagram, valueLabels, band);
	const table = labelBoxes
		? undefined
		: diagram.series.map((series) =>
				series.values.map((value) => measure(formatValue(value, parts), VALUE_FONT)),
			);
	if (table) band = Math.max(band, ...table.flat().map((cell) => cell.width + 8));
	const perUnit = LINE_PLOT_HEIGHT / (scale.max - scale.min);
	return {
		diagram,
		parts,
		band,
		xOf: (index: number) => band * (index + 0.5),
		yOf: (value: number) => (scale.max - value) * perUnit,
		scale,
		axis: valueAxis(scale, parts),
		valueLabels,
		labelBoxes,
		table,
		plotRight: band * n,
	};
}

function placeLinePlotRules(sheet: MarkSheet, frame: LineFrame): void {
	const { scale, yOf, plotRight } = frame;
	if (scale.min < 0 && scale.max > 0)
		sheet.line("chart:baseline", { x: 0, y: yOf(0) }, { x: plotRight, y: yOf(0) }, "baseline");
	sheet.line(
		"chart:axis",
		{ x: 0, y: LINE_PLOT_HEIGHT },
		{ x: plotRight, y: LINE_PLOT_HEIGHT },
		"axis",
	);
}

function placeLineCategories(sheet: MarkSheet, frame: LineFrame): number {
	const height = LINE_PLOT_HEIGHT;
	let labelsBottom = height;
	frame.diagram.categories.forEach((category, c) => {
		const x = frame.xOf(c);
		sheet.line(`chart:category-tick:${c}`, { x, y: height }, { x, y: height + 5 }, "axis");
		const name = wrapped(category, frame.band - 10, CATEGORY_FONT);
		const box = sheet.text(
			`chart:category:${c}`,
			name,
			x - name.width / 2,
			height + 9,
			CATEGORY_FONT,
			"ink",
		);
		labelsBottom = Math.max(labelsBottom, box.bottom);
	});
	return labelsBottom;
}

function placeLineSeries(sheet: MarkSheet, frame: LineFrame): void {
	const { diagram, xOf, yOf, parts } = frame;
	diagram.series.forEach((series, s) => {
		const groupId = `chart:series:${s}`;
		series.values
			.slice(1)
			.forEach((value, index) =>
				sheet.line(
					`chart:line:${s}:${index + 1}`,
					{ x: xOf(index), y: yOf(series.values[index]!) },
					{ x: xOf(index + 1), y: yOf(value) },
					"series",
					{ series: s, groupId },
				),
			);
		series.values.forEach((value, c) =>
			placeMarker(
				sheet,
				`chart:point:${c}:${s}`,
				s,
				xOf(c),
				yOf(value),
				dataPointLabel(diagram, c, s, formatValue(value, parts)),
				groupId,
			),
		);
	});
}

/** Keys line up in one column, each series name left-aligned after its key. */
function placeValueTable(
	sheet: MarkSheet,
	frame: LineFrame,
	table: readonly (readonly Measured[])[],
	labelsBottom: number,
): number {
	const { diagram, xOf } = frame;
	let rowTop = labelsBottom + 12;
	const names = diagram.series.map((series) =>
		series.name ? wrapped(series.name, 200, VALUE_FONT) : undefined,
	);
	const nameColumn = Math.max(0, ...names.map((name) => (name ? name.width + 6 : 0)));
	const keyRight = -10 - nameColumn;
	table.forEach((cells, s) => {
		const groupId = `chart:table:${s}`;
		const name = names[s];
		const rowHeight = Math.max(cells[0]!.height, name?.height ?? 0);
		const centerY = rowTop + rowHeight / 2;
		sheet.line(
			`chart:table-key:${s}:line`,
			{ x: keyRight - 22, y: centerY },
			{ x: keyRight, y: centerY },
			"series",
			{ series: s, groupId },
		);
		placeMarker(
			sheet,
			`chart:table-key:${s}`,
			s,
			keyRight - 11,
			centerY,
			seriesName(diagram, s),
			groupId,
		);
		if (name)
			sheet.text(
				`chart:table-name:${s}`,
				name,
				keyRight + 6,
				rowTop + (rowHeight - name.height) / 2,
				VALUE_FONT,
				"ink",
				"left",
				groupId,
			);
		cells.forEach((cell, c) =>
			sheet.text(
				`chart:table:${c}:${s}`,
				cell,
				xOf(c) - cell.width / 2,
				rowTop + (rowHeight - cell.height) / 2,
				VALUE_FONT,
				"muted",
				"center",
				groupId,
			),
		);
		rowTop += rowHeight + 4;
	});
	return rowTop - 4;
}

export function placeLines(sheet: MarkSheet, diagram: ChartDiagram): void {
	const frame = lineFrame(diagram);
	placeLeftValueGrid(sheet, frame.axis, frame.yOf, frame.plotRight);
	placeLinePlotRules(sheet, frame);
	let labelsBottom = placeLineCategories(sheet, frame);
	placeLineSeries(sheet, frame);
	if (frame.table) labelsBottom = placeValueTable(sheet, frame, frame.table, labelsBottom);
	frame.labelBoxes?.forEach((box, c) =>
		sheet.text(
			`chart:value:${c}:0`,
			frame.valueLabels![c]!,
			box.left,
			box.top,
			VALUE_FONT,
			"muted",
			"center",
			"chart:series:0",
		),
	);
	placeLeftValueAxisTitle(sheet, diagram, frame.axis, frame.plotRight);
	placeBottomCategoryAxisTitle(sheet, diagram, frame.plotRight, labelsBottom);
}
