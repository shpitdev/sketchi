import { measure, type Measured } from "../../measure-text";
import { type BarPlan } from "./bar-geometry";
import {
	AXIS_TITLE_FONT,
	BAR_GAP,
	CATEGORY_FONT,
	LABEL_GAP,
	TICK_FONT,
	VALUE_FONT,
} from "./chart-metrics";
import { stackLabels } from "./label-stack";
import { dataPointLabel, type MarkSheet } from "./placed-marks";
import { wrapped } from "./text-wrap";
import { scaleWithRoom, valueAxis, type ValueAxis, widestTick } from "./value-axis";
import { extendScale, type ValueScale } from "./value-scale";

/** Horizontal bars run this far at full scale. */
const BAR_PLOT_WIDTH = 480;
const CATEGORY_LABEL_MAX_WIDTH = 220;

interface BarSegment {
	readonly s: number;
	readonly value: number;
	readonly text: Measured;
	readonly left: number;
	readonly right: number;
	readonly inside: boolean;
}

interface BarFrame {
	readonly plan: BarPlan;
	readonly thickness: number;
	readonly groupHeight: number;
	readonly nameWidth: number;
	readonly names: readonly Measured[];
	readonly xOf: (value: number) => number;
	readonly segments: readonly (readonly BarSegment[])[];
	readonly rowSpace: number;
	readonly band: number;
	readonly axis: ValueAxis;
	readonly plotBottom: number;
	readonly zeroX: number;
}

/**
 * Stacked segments in pixels. A value fits inside when its text box does; any other sits in
 * a row below the stack.
 */
function barSegments(plan: BarPlan, thickness: number, scale: ValueScale): BarSegment[][] {
	const unit = BAR_PLOT_WIDTH / (scale.max - scale.min);
	const x = (value: number) => (value - scale.min) * unit;
	return plan.diagram.categories.map((_, c) => {
		let up = 0;
		let down = 0;
		return plan.diagram.series.map((_, s) => {
			const { value, text } = plan.labels[c]![s]!;
			const from = value >= 0 ? up : down;
			const to = from + value;
			if (value >= 0) up = to;
			else down = to;
			let left = x(Math.min(from, to));
			let right = x(Math.max(from, to));
			if (right - left < 0.5) {
				if (value >= 0) right = left + 0.5;
				else left = right - 0.5;
			}
			const inside = right - left >= text.width + 6 && thickness >= text.height + 1;
			return { s, value, text, left, right, inside };
		});
	});
}

/**
 * Tick labels must clear each other along the bottom, so the scale takes fewer intervals
 * when they do not; stacked, it grows a step until negative labels fit left of zero.
 */
function barScale(plan: BarPlan, thickness: number): ValueScale {
	const width = BAR_PLOT_WIDTH;
	// Every label that sits past a bar's end, with the value that end reaches.
	const endLabels = plan.stacked
		? plan.totals.flatMap((total) => [total.up, total.down].filter((label) => label !== undefined))
		: plan.labels.flat();
	const widest = (side: "up" | "down") => (scale: ValueScale, perUnit: number) =>
		endLabels.some((label) => {
			if ((side === "up") !== label.value >= 0) return false;
			const room =
				side === "up" ? (scale.max - label.value) * perUnit : (label.value - scale.min) * perUnit;
			return room < label.text.width + LABEL_GAP + 4;
		});
	let scale = scaleWithRoom(plan.domain, width, widest("up"), widest("down"));
	for (let target = 4; target >= 2; target -= 1) {
		const axis = valueAxis(scale, plan.parts);
		const spacing = (width / (scale.max - scale.min)) * scale.step;
		if (spacing >= widestTick(axis) + 12) break;
		scale = scaleWithRoom(plan.domain, width, widest("up"), widest("down"), target);
	}
	for (let attempt = 0; plan.stacked && attempt < 6; attempt += 1) {
		const zero = (-scale.min / (scale.max - scale.min)) * width;
		const need = Math.max(
			0,
			...barSegments(plan, thickness, scale).map((stack) =>
				stack
					.filter((segment) => !segment.inside && segment.value < 0)
					.reduce((sum, segment) => sum + segment.text.width + 6, 0),
			),
		);
		if (need === 0 || need <= zero - 2) break;
		scale = extendScale(scale, true, false);
	}
	return scale;
}

function barFrame(plan: BarPlan): BarFrame {
	const { diagram, stacked } = plan;
	const bars = stacked ? 1 : diagram.series.length;
	const valueHeight = measure("0", VALUE_FONT).height;
	// Grouped bars stay tall enough for the value beside each one.
	const thickness = bars === 1 ? 24 : Math.max(valueHeight - 2, Math.round(44 / bars));
	const groupHeight = bars * thickness + (bars - 1) * BAR_GAP;
	const natural = Math.max(
		...diagram.categories.map((category) => measure(category, CATEGORY_FONT).width),
	);
	const nameWidth = Math.min(CATEGORY_LABEL_MAX_WIDTH, natural);
	const names = diagram.categories.map((category) => wrapped(category, nameWidth, CATEGORY_FONT));
	const scale = barScale(plan, thickness);
	const perUnit = BAR_PLOT_WIDTH / (scale.max - scale.min);
	const xOf = (value: number) => (value - scale.min) * perUnit;
	const segments = barSegments(plan, thickness, scale);
	const rowSpace =
		stacked && segments.flat().some((segment) => !segment.inside) ? valueHeight + 10 : 0;
	const band = Math.max(groupHeight + 14, ...names.map((name) => name.height + 8)) + rowSpace;
	return {
		plan,
		thickness,
		groupHeight,
		nameWidth,
		names,
		xOf,
		segments,
		rowSpace,
		band,
		axis: valueAxis(scale, plan.parts),
		plotBottom: band * diagram.categories.length,
		zeroX: xOf(0),
	};
}

function placeBottomValueAxis(sheet: MarkSheet, frame: BarFrame): void {
	const { axis, xOf, plotBottom, zeroX } = frame;
	axis.scale.ticks.forEach((tick, index) => {
		const x = xOf(tick);
		const label = axis.labels[index]!;
		sheet.line(`chart:grid:${index}`, { x, y: 0 }, { x, y: plotBottom }, "grid");
		sheet.text(
			`chart:tick:${index}`,
			label,
			x - label.width / 2,
			plotBottom + 6,
			TICK_FONT,
			"muted",
		);
	});
	sheet.line("chart:baseline", { x: zeroX, y: 0 }, { x: zeroX, y: plotBottom }, "baseline");
}

function placeBarRow(sheet: MarkSheet, frame: BarFrame, c: number, groupTop: number): void {
	const { plan, thickness, xOf, segments } = frame;
	const { diagram, stacked } = plan;
	diagram.series.forEach((_, s) => {
		const { value, text } = plan.labels[c]![s]!;
		const id = `chart:bar:${c}:${s}`;
		const groupId = stacked ? `chart:stack:${c}` : id;
		const top = stacked ? groupTop : groupTop + s * (thickness + BAR_GAP);
		let left: number;
		let right: number;
		if (stacked) ({ left, right } = segments[c]![s]!);
		else {
			left = xOf(Math.min(0, value));
			right = xOf(Math.max(0, value));
			if (right - left < 0.5) {
				if (value >= 0) right = left + 0.5;
				else left = right - 0.5;
			}
		}
		if (value !== 0)
			sheet.shape(
				id,
				"rectangle",
				{ x: left, y: top, width: right - left, height: thickness },
				dataPointLabel(diagram, c, s, text.text),
				{ role: stacked ? "stacked-bar" : "bar", series: s, groupId },
			);
		if (stacked) {
			if (segments[c]![s]!.inside)
				sheet.text(
					`chart:value:${c}:${s}`,
					text,
					(left + right - text.width) / 2,
					top + (thickness - text.height) / 2,
					VALUE_FONT,
					{ onSeries: s },
					"center",
					groupId,
				);
			return;
		}
		const labelLeft = value >= 0 ? right + LABEL_GAP : left - LABEL_GAP - text.width;
		sheet.text(
			`chart:value:${c}:${s}`,
			text,
			labelLeft,
			top + (thickness - text.height) / 2,
			VALUE_FONT,
			"muted",
			value >= 0 ? "left" : "right",
			groupId,
		);
	});
}

function placeBarTotals(sheet: MarkSheet, frame: BarFrame, c: number, center: number): void {
	const totals = frame.plan.totals[c]!;
	const groupId = `chart:stack:${c}`;
	if (totals.up)
		sheet.text(
			`chart:total:${c}`,
			totals.up.text,
			frame.xOf(totals.up.value) + LABEL_GAP,
			center - totals.up.text.height / 2,
			VALUE_FONT,
			"ink",
			"left",
			groupId,
		);
	if (totals.down)
		sheet.text(
			`chart:total-negative:${c}`,
			totals.down.text,
			frame.xOf(totals.down.value) - LABEL_GAP - totals.down.text.width,
			center - totals.down.text.height / 2,
			VALUE_FONT,
			"ink",
			"right",
			groupId,
		);
}

/**
 * Outside labels line up in a row under the stack, each on an elbow leader.
 * Labels keep to their own side of the bold zero baseline.
 */
function placeOutsideBarLabels(
	sheet: MarkSheet,
	frame: BarFrame,
	c: number,
	groupTop: number,
): void {
	const { segments, zeroX, groupHeight } = frame;
	const groupId = `chart:stack:${c}`;
	const outside = segments[c]!.filter((segment) => !segment.inside);
	const barsBottom = groupTop + groupHeight;
	const rowTop = barsBottom + 7;
	const lefts = new Map<BarSegment, number>();
	for (const positive of [true, false]) {
		const side = outside.filter((segment) => segment.value >= 0 === positive);
		stackLabels(
			side.map((segment) => ({
				preferred: (segment.left + segment.right) / 2,
				size: segment.text.width,
			})),
			positive ? zeroX + 2 : 0,
			positive ? Infinity : zeroX - 2,
			6,
		).forEach((left, index) => lefts.set(side[index]!, left));
	}
	outside.forEach((segment) => {
		const left = lefts.get(segment)!;
		const segmentX = (segment.left + segment.right) / 2;
		sheet.line(
			`chart:leader:${c}:${segment.s}:a`,
			{ x: segmentX, y: barsBottom + 1 },
			{ x: segmentX, y: barsBottom + 3 },
			"leader",
			{ groupId },
		);
		sheet.line(
			`chart:leader:${c}:${segment.s}:b`,
			{ x: segmentX, y: barsBottom + 3 },
			{ x: left + segment.text.width / 2, y: rowTop - 1 },
			"leader",
			{ groupId },
		);
		sheet.text(
			`chart:value:${c}:${segment.s}`,
			segment.text,
			left,
			rowTop,
			VALUE_FONT,
			"muted",
			"center",
			groupId,
		);
	});
}

function placeBarCategory(sheet: MarkSheet, frame: BarFrame, c: number): void {
	const { band, rowSpace, groupHeight } = frame;
	// Bars center in the band above any row of outside labels.
	const center = band * c + (band - rowSpace) / 2;
	const name = frame.names[c]!;
	sheet.text(
		`chart:category:${c}`,
		name,
		-10 - name.width,
		center - name.height / 2,
		CATEGORY_FONT,
		"ink",
		"right",
	);
	const groupTop = center - groupHeight / 2;
	placeBarRow(sheet, frame, c, groupTop);
	if (frame.plan.stacked) {
		placeBarTotals(sheet, frame, c, center);
		placeOutsideBarLabels(sheet, frame, c, groupTop);
	}
}

function placeBarAxisTitles(sheet: MarkSheet, frame: BarFrame): void {
	const { diagram } = frame.plan;
	const tickHeight = frame.axis.labels[0]!.height;
	if (diagram.valueAxisTitle) {
		const title = wrapped(diagram.valueAxisTitle, Math.max(BAR_PLOT_WIDTH, 200), AXIS_TITLE_FONT);
		sheet.text(
			"chart:value-axis-title",
			title,
			(BAR_PLOT_WIDTH - title.width) / 2,
			frame.plotBottom + 6 + tickHeight + 10,
			AXIS_TITLE_FONT,
			"muted",
		);
	}
	if (diagram.categoryAxisTitle) {
		const title = wrapped(
			diagram.categoryAxisTitle,
			Math.max(frame.nameWidth, 160),
			AXIS_TITLE_FONT,
		);
		sheet.text(
			"chart:category-axis-title",
			title,
			-10 - title.width,
			-8 - title.height,
			AXIS_TITLE_FONT,
			"muted",
			"right",
		);
	}
}

export function placeHorizontalBars(sheet: MarkSheet, plan: BarPlan): void {
	const frame = barFrame(plan);
	placeBottomValueAxis(sheet, frame);
	plan.diagram.categories.forEach((_, c) => placeBarCategory(sheet, frame, c));
	placeBarAxisTitles(sheet, frame);
}
