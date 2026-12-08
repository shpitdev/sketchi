import { measure, type Measured } from "../../measure-text";
import { type BarPlan, type ColumnGroup, columnGroup } from "./bar-geometry";
import {
	BAR_GAP,
	CATEGORY_FONT,
	COLUMN_LABEL_LINES,
	LABEL_GAP,
	MIN_PLOT_WIDTH,
	VALUE_FONT,
} from "./chart-metrics";
import { stackLabels } from "./label-stack";
import { dataPointLabel, type MarkSheet } from "./placed-marks";
import { bandForLabels, wrapped } from "./text-wrap";
import {
	placeBottomCategoryAxisTitle,
	placeLeftValueAxisTitle,
	placeLeftValueGrid,
	scaleWithRoom,
	valueAxis,
	type ValueAxis,
} from "./value-axis";
import { extendScale, type ValueScale } from "./value-scale";

const COLUMN_PLOT_HEIGHT = 300;
/** A stacked segment's outside label starts this far past its stack's widest part. */
const LEADER_RUN = 10;

interface ColumnSegment {
	readonly s: number;
	readonly value: number;
	readonly text: Measured;
	readonly top: number;
	readonly bottom: number;
	readonly inside: boolean;
}

interface ColumnFrame {
	readonly plan: BarPlan;
	readonly group: ColumnGroup;
	readonly scale: ValueScale;
	readonly yOf: (value: number) => number;
	readonly segments: readonly (readonly ColumnSegment[])[];
	readonly band: number;
	readonly axis: ValueAxis;
	readonly zeroY: number;
	readonly plotRight: number;
}

/**
 * Stacked segments in pixels. A value fits inside when its text box does; any other sits
 * beside the stack.
 */
function columnSegments(plan: BarPlan, group: ColumnGroup, scale: ValueScale): ColumnSegment[][] {
	const height = COLUMN_PLOT_HEIGHT;
	const unit = height / (scale.max - scale.min);
	const y = (value: number) => (scale.max - value) * unit;
	return plan.diagram.categories.map((_, c) => {
		let up = 0;
		let down = 0;
		return plan.diagram.series.map((_, s) => {
			const { value, text } = plan.labels[c]![s]!;
			const from = value >= 0 ? up : down;
			const to = from + value;
			if (value >= 0) up = to;
			else down = to;
			// A sliver too thin to draw keeps half a pixel, anchored where the bar starts.
			let top = y(Math.max(from, to));
			let bottom = y(Math.min(from, to));
			if (bottom - top < 0.5) {
				if (value >= 0) top = bottom - 0.5;
				else bottom = top + 0.5;
			}
			const inside = bottom - top >= text.height + 1 && text.width + 6 <= group.thickness;
			return { s, value, text, top, bottom, inside };
		});
	});
}

/** The scale grows a step until every label beside a stack has room on its side of zero. */
function columnScale(plan: BarPlan, group: ColumnGroup): ValueScale {
	const { diagram, stacked } = plan;
	const height = COLUMN_PLOT_HEIGHT;
	const labelRoom = measure("0", VALUE_FONT).height + LABEL_GAP + 2;
	const upExtents = (category: number) =>
		stacked
			? (plan.totals[category]!.up?.value ?? 0)
			: Math.max(0, ...plan.labels[category]!.map((label) => label.value));
	const downExtents = (category: number) =>
		stacked
			? (plan.totals[category]!.down?.value ?? 0)
			: Math.min(0, ...plan.labels[category]!.map((label) => label.value));
	const hasUp = (category: number) =>
		stacked
			? plan.totals[category]!.up !== undefined
			: plan.labels[category]!.some((label) => label.value >= 0);
	const hasDown = (category: number) =>
		stacked
			? plan.totals[category]!.down !== undefined
			: plan.labels[category]!.some((label) => label.value < 0);
	const categories = diagram.categories.map((_, index) => index);
	let scale = scaleWithRoom(
		plan.domain,
		height,
		(candidate, perUnit) =>
			categories.some((c) => hasUp(c) && (candidate.max - upExtents(c)) * perUnit < labelRoom),
		(candidate, perUnit) =>
			categories.some((c) => hasDown(c) && (downExtents(c) - candidate.min) * perUnit < labelRoom),
	);
	for (let attempt = 0; stacked && attempt < 6; attempt += 1) {
		const candidate = columnSegments(plan, group, scale);
		const zero = (scale.max / (scale.max - scale.min)) * height;
		const need = (positive: boolean) =>
			Math.max(
				0,
				...candidate.map((stack) =>
					stack
						.filter((segment) => !segment.inside && segment.value >= 0 === positive)
						.reduce((sum, segment) => sum + segment.text.height + 2, 0),
				),
			);
		const above = need(true) > 0 && need(true) > zero - 2;
		const below = need(false) > 0 && need(false) > height - zero - 2;
		if (!above && !below) break;
		scale = extendScale(scale, below, above);
	}
	return scale;
}

/** Half the widest of a stack and its totals: outside labels start past it. */
function stackHalf(plan: BarPlan, group: ColumnGroup, c: number): number {
	return (
		Math.max(
			group.thickness,
			plan.totals[c]!.up?.text.width ?? 0,
			plan.totals[c]!.down?.text.width ?? 0,
		) / 2
	);
}

function columnBand(
	plan: BarPlan,
	group: ColumnGroup,
	segments: readonly (readonly ColumnSegment[])[],
): number {
	const { diagram, stacked } = plan;
	const n = diagram.categories.length;
	const forced = diagram.orientation === "vertical";
	const outsideWidth = stacked
		? Math.max(
				0,
				...segments.flat().flatMap((segment) => (segment.inside ? [] : [segment.text.width])),
			)
		: 0;
	return Math.max(
		bandForLabels(
			diagram.categories,
			group.band,
			forced ? 3 : COLUMN_LABEL_LINES,
			forced ? 200 : 161,
		),
		MIN_PLOT_WIDTH / n,
		outsideWidth > 0
			? 2 * Math.max(...diagram.categories.map((_, c) => stackHalf(plan, group, c))) +
					LEADER_RUN +
					outsideWidth +
					6
			: 0,
	);
}

function columnFrame(plan: BarPlan): ColumnFrame {
	const group = columnGroup(plan);
	const scale = columnScale(plan, group);
	const perUnit = COLUMN_PLOT_HEIGHT / (scale.max - scale.min);
	const yOf = (value: number) => (scale.max - value) * perUnit;
	const segments = columnSegments(plan, group, scale);
	const band = columnBand(plan, group, segments);
	return {
		plan,
		group,
		scale,
		yOf,
		segments,
		band,
		axis: valueAxis(scale, plan.parts),
		zeroY: yOf(0),
		plotRight: band * plan.diagram.categories.length,
	};
}

function placeColumnBars(sheet: MarkSheet, frame: ColumnFrame, c: number, groupLeft: number): void {
	const { plan, group, yOf, segments } = frame;
	const { diagram, stacked } = plan;
	diagram.series.forEach((_, s) => {
		const { value, text } = plan.labels[c]![s]!;
		const id = `chart:bar:${c}:${s}`;
		const groupId = stacked ? `chart:stack:${c}` : id;
		const left = stacked ? groupLeft : groupLeft + s * (group.thickness + BAR_GAP);
		let top: number;
		let bottom: number;
		if (stacked) ({ top, bottom } = segments[c]![s]!);
		else {
			top = yOf(Math.max(0, value));
			bottom = yOf(Math.min(0, value));
			if (bottom - top < 0.5) {
				if (value >= 0) top = bottom - 0.5;
				else bottom = top + 0.5;
			}
		}
		if (value !== 0)
			sheet.shape(
				id,
				"rectangle",
				{ x: left, y: top, width: group.thickness, height: bottom - top },
				dataPointLabel(diagram, c, s, text.text),
				{ role: stacked ? "stacked-bar" : "bar", series: s, groupId },
			);
		if (stacked) {
			// Segment values sit inside when they fit; the rest go beside the stack.
			if (segments[c]![s]!.inside)
				sheet.text(
					`chart:value:${c}:${s}`,
					text,
					left + (group.thickness - text.width) / 2,
					(top + bottom - text.height) / 2,
					VALUE_FONT,
					{ onSeries: s },
					"center",
					groupId,
				);
			return;
		}
		const labelTop = value >= 0 ? top - LABEL_GAP - text.height : bottom + LABEL_GAP;
		sheet.text(
			`chart:value:${c}:${s}`,
			text,
			left + (group.thickness - text.width) / 2,
			labelTop,
			VALUE_FONT,
			"muted",
			"center",
			groupId,
		);
	});
}

/**
 * Outside labels stack in a column past the stack and its totals, each on an elbow leader
 * from its segment: none crosses the total or a neighbouring band. Labels keep to their own
 * side of the bold zero baseline.
 */
function placeOutsideColumnLabels(
	sheet: MarkSheet,
	frame: ColumnFrame,
	c: number,
	center: number,
	groupLeft: number,
): void {
	const { plan, group, segments, zeroY } = frame;
	const outside = segments[c]!.filter((segment) => !segment.inside);
	const columnLeft = center + stackHalf(plan, group, c) + LEADER_RUN;
	const tops = new Map<ColumnSegment, number>();
	for (const positive of [true, false]) {
		const side = outside.filter((segment) => segment.value >= 0 === positive);
		stackLabels(
			side.map((segment) => ({
				preferred: (segment.top + segment.bottom) / 2,
				size: segment.text.height,
			})),
			positive ? 0 : zeroY + 2,
			positive ? zeroY - 2 : COLUMN_PLOT_HEIGHT,
			2,
		).forEach((top, index) => tops.set(side[index]!, top));
	}
	const groupId = `chart:stack:${c}`;
	outside.forEach((segment) => {
		const top = tops.get(segment)!;
		const segmentY = (segment.top + segment.bottom) / 2;
		sheet.line(
			`chart:leader:${c}:${segment.s}:a`,
			{ x: groupLeft + group.thickness + 1, y: segmentY },
			{ x: columnLeft - 4, y: segmentY },
			"leader",
			{ groupId },
		);
		sheet.line(
			`chart:leader:${c}:${segment.s}:b`,
			{ x: columnLeft - 4, y: segmentY },
			{ x: columnLeft - 1, y: top + segment.text.height / 2 },
			"leader",
			{ groupId },
		);
		sheet.text(
			`chart:value:${c}:${segment.s}`,
			segment.text,
			columnLeft,
			top,
			VALUE_FONT,
			"muted",
			"left",
			groupId,
		);
	});
}

function placeColumnTotals(sheet: MarkSheet, frame: ColumnFrame, c: number, center: number): void {
	const totals = frame.plan.totals[c]!;
	const groupId = `chart:stack:${c}`;
	if (totals.up)
		sheet.text(
			`chart:total:${c}`,
			totals.up.text,
			center - totals.up.text.width / 2,
			frame.yOf(totals.up.value) - LABEL_GAP - totals.up.text.height,
			VALUE_FONT,
			"ink",
			"center",
			groupId,
		);
	if (totals.down)
		sheet.text(
			`chart:total-negative:${c}`,
			totals.down.text,
			center - totals.down.text.width / 2,
			frame.yOf(totals.down.value) + LABEL_GAP,
			VALUE_FONT,
			"ink",
			"center",
			groupId,
		);
}

function placeColumnCategory(sheet: MarkSheet, frame: ColumnFrame, c: number): number {
	const { plan, group, band } = frame;
	const groupWidth = group.bars * group.thickness + (group.bars - 1) * BAR_GAP;
	const center = band * (c + 0.5);
	const groupLeft = center - groupWidth / 2;
	const name = wrapped(plan.diagram.categories[c]!, band - 10, CATEGORY_FONT);
	const box = sheet.text(
		`chart:category:${c}`,
		name,
		center - name.width / 2,
		COLUMN_PLOT_HEIGHT + 8,
		CATEGORY_FONT,
		"ink",
	);
	placeColumnBars(sheet, frame, c, groupLeft);
	if (plan.stacked) {
		placeOutsideColumnLabels(sheet, frame, c, center, groupLeft);
		placeColumnTotals(sheet, frame, c, center);
	}
	return box.bottom;
}

export function placeColumns(sheet: MarkSheet, plan: BarPlan): void {
	const frame = columnFrame(plan);
	placeLeftValueGrid(sheet, frame.axis, frame.yOf, frame.plotRight);
	sheet.line(
		"chart:baseline",
		{ x: 0, y: frame.zeroY },
		{ x: frame.plotRight, y: frame.zeroY },
		"baseline",
	);
	let labelsBottom = COLUMN_PLOT_HEIGHT;
	plan.diagram.categories.forEach((_, c) => {
		labelsBottom = Math.max(labelsBottom, placeColumnCategory(sheet, frame, c));
	});
	placeLeftValueAxisTitle(sheet, plan.diagram, frame.axis, frame.plotRight);
	placeBottomCategoryAxisTitle(sheet, plan.diagram, frame.plotRight, labelsBottom);
}
