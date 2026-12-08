import { type CanvasPoint as Point, wrapTextToWidth } from "@sketchi/drawing";
import { type ChartDiagram } from "../document";
import { measure, type Measured } from "../../measure-text";
import { SLICE_FONT } from "./chart-metrics";
import { type Box, type MarkSheet } from "./placed-marks";
import { formatValue, piePercentages, unitParts } from "./value-scale";

const PIE_RADIUS = 150;
const DONUT_RATIO = 0.58;
const PIE_LABEL_WIDTH = 160;
const PIE_ARC_STEP = (3 * Math.PI) / 180;
/** Outside labels this close to vertical may move to the other column to balance the sides. */
const PIE_SWAP_ANGLE = (20 * Math.PI) / 180;
/** A full slice stops this far (radians) short of closing on its own first point. */
const FULL_SLICE_GAP = 1e-4;

interface Slice {
	readonly index: number;
	readonly start: number;
	readonly end: number;
	readonly mid: number;
}

interface OutsideLabel {
	readonly slice: Slice;
	readonly text: Measured;
	side: 1 | -1;
	readonly preferred: number;
}

function arcPoints(radius: number, start: number, end: number): Point[] {
	const steps = Math.max(1, Math.ceil(Math.abs(end - start) / PIE_ARC_STEP));
	return Array.from({ length: steps + 1 }, (_, step) => {
		const angle = start + ((end - start) * step) / steps;
		return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
	});
}

function distanceToRay(point: Point, angle: number, length: number): number {
	const dx = Math.cos(angle);
	const dy = Math.sin(angle);
	const along = Math.max(0, Math.min(length, point.x * dx + point.y * dy));
	return Math.hypot(point.x - along * dx, point.y - along * dy);
}

/** Whether a box sits inside a slice, at least `margin` from every edge. */
function boxInSlice(box: Box, slice: Slice, inner: number, outer: number, margin: number): boolean {
	const span = slice.end - slice.start;
	const corners = [
		{ x: box.left, y: box.top },
		{ x: box.right, y: box.top },
		{ x: box.right, y: box.bottom },
		{ x: box.left, y: box.bottom },
	];
	return corners.every((corner) => {
		const radius = Math.hypot(corner.x, corner.y);
		if (radius > outer - margin || radius < inner + margin) return false;
		if (span >= 2 * Math.PI - 1e-9) return true;
		let angle = Math.atan2(corner.y, corner.x) - slice.start;
		angle = ((angle % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
		return (
			angle <= span &&
			distanceToRay(corner, slice.start, outer) >= margin &&
			distanceToRay(corner, slice.end, outer) >= margin
		);
	});
}

function pieSlices(shares: readonly number[]): Slice[] {
	let cursor = -Math.PI / 2;
	return shares.map((share, index) => {
		const span = (share / 100) * 2 * Math.PI;
		const slice = { index, start: cursor, end: cursor + span, mid: cursor + span / 2 };
		cursor += span;
		return slice;
	});
}

function slicePoints(slice: Slice, inner: number, outer: number): Point[] {
	const full = slice.end - slice.start >= 2 * Math.PI - 1e-9;
	const outerArc = arcPoints(outer, slice.start, full ? slice.end - FULL_SLICE_GAP : slice.end);
	return inner > 0
		? [...outerArc, ...arcPoints(inner, full ? slice.end - FULL_SLICE_GAP : slice.end, slice.start)]
		: full
			? outerArc
			: [{ x: 0, y: 0 }, ...outerArc];
}

function placeSlices(sheet: MarkSheet, diagram: ChartDiagram, inner: number): OutsideLabel[] {
	const outer = PIE_RADIUS;
	const values = diagram.series[0]!.values;
	const parts = unitParts(diagram.unit);
	const { labels: percentages, shares } = piePercentages(values);
	// Percent data reads as its share only when the share states the very value; otherwise
	// the authored value shows beside it.
	const percent = diagram.unit?.trim() === "%";
	const outside: OutsideLabel[] = [];
	for (const slice of pieSlices(shares)) {
		const category = diagram.categories[slice.index]!;
		const valueText = formatValue(values[slice.index]!, parts);
		const share = percentages[slice.index]!;
		const groupId = `chart:slice:${slice.index}`;
		const span = slice.end - slice.start;
		if (span > 0.0035)
			sheet.polygon(
				groupId,
				slicePoints(slice, inner, outer),
				`${category}: ${share} (${valueText})`,
				{
					role: "slice",
					series: slice.index,
					groupId,
				},
			);
		const line = percent && share === valueText ? share : `${share} · ${valueText}`;
		const insideText = measure(
			`${wrapTextToWidth(category, 110, SLICE_FONT)}\n${line}`,
			SLICE_FONT,
		);
		const radius = inner > 0 ? (inner + outer) / 2 : outer * 0.6;
		const cx = radius * Math.cos(slice.mid);
		const cy = radius * Math.sin(slice.mid);
		const box = {
			left: cx - insideText.width / 2,
			top: cy - insideText.height / 2,
			right: cx + insideText.width / 2,
			bottom: cy + insideText.height / 2,
		};
		if (span > 0.0035 && boxInSlice(box, slice, inner, outer, 6)) {
			sheet.text(
				`chart:slice-label:${slice.index}`,
				insideText,
				box.left,
				box.top,
				SLICE_FONT,
				{ onSeries: slice.index },
				"center",
				groupId,
			);
			continue;
		}
		const text = measure(
			`${wrapTextToWidth(category, PIE_LABEL_WIDTH, SLICE_FONT)}\n${line}`,
			SLICE_FONT,
		);
		const side = Math.cos(slice.mid) >= -1e-9 ? 1 : -1;
		outside.push({ slice, text, side, preferred: (outer + 16) * Math.sin(slice.mid) });
	}
	return outside;
}

/**
 * A label within 20° of straight up or down may take either side, so a run of thin slices
 * near the top or bottom splits across both columns. Only the fuller side gives labels away,
 * nearest the vertical first; their leaders stay farther out than the pie's rim.
 */
function balanceSides(outside: OutsideLabel[]): void {
	const count = (side: 1 | -1) => outside.filter((entry) => entry.side === side).length;
	const nearVertical = (entry: OutsideLabel) => Math.abs(Math.cos(entry.slice.mid));
	for (const entry of outside
		.filter((candidate) => nearVertical(candidate) < Math.sin(PIE_SWAP_ANGLE))
		.toSorted((a, b) => nearVertical(a) - nearVertical(b)))
		if (count(entry.side) - 1 > count(entry.side === 1 ? -1 : 1))
			entry.side = entry.side === 1 ? -1 : 1;
}

/** How far round from its column's level a label's slice sits, past the vertical for swapped ones. */
function sweep(entry: OutsideLabel): number {
	return Math.atan2(Math.abs(Math.sin(entry.slice.mid)), entry.side * Math.cos(entry.slice.mid));
}

/**
 * Labels above the pie's equator stack upward and those below stack downward, in sweep order,
 * so every leader runs outward from its slice: none crosses the pie, another leader or a label.
 */
function stackColumn(entries: readonly OutsideLabel[]): { entry: OutsideLabel; top: number }[] {
	const upper = entries
		.filter((entry) => entry.preferred < 0)
		.toSorted((a, b) => sweep(a) - sweep(b));
	const lower = entries
		.filter((entry) => entry.preferred >= 0)
		.toSorted((a, b) => sweep(a) - sweep(b));
	const tops = new Map<OutsideLabel, number>();
	let ceiling = Infinity;
	for (const entry of upper) {
		const top = Math.min(entry.preferred - entry.text.height / 2, ceiling - 6 - entry.text.height);
		tops.set(entry, top);
		ceiling = top;
	}
	let floor = upper.length
		? Math.max(...upper.map((entry) => tops.get(entry)! + entry.text.height)) + 6
		: -Infinity;
	for (const entry of lower) {
		const top = Math.max(entry.preferred - entry.text.height / 2, floor);
		tops.set(entry, top);
		floor = top + entry.text.height + 6;
	}
	return [...upper, ...lower].map((entry) => ({ entry, top: tops.get(entry)! }));
}

function placeOutsideSliceLabels(sheet: MarkSheet, outside: OutsideLabel[]): void {
	const outer = PIE_RADIUS;
	for (const side of [1, -1] as const) {
		for (const { entry, top } of stackColumn(outside.filter((entry) => entry.side === side))) {
			const centerY = top + entry.text.height / 2;
			const columnX = side * (outer + 30);
			const left = side > 0 ? columnX : columnX - entry.text.width;
			const groupId = `chart:slice:${entry.slice.index}`;
			const anchor = {
				x: (outer + 2) * Math.cos(entry.slice.mid),
				y: (outer + 2) * Math.sin(entry.slice.mid),
			};
			const elbow = {
				x: (outer + 14) * Math.cos(entry.slice.mid),
				y: (outer + 14) * Math.sin(entry.slice.mid),
			};
			sheet.line(`chart:leader:${entry.slice.index}:a`, anchor, elbow, "leader", { groupId });
			sheet.line(
				`chart:leader:${entry.slice.index}:b`,
				elbow,
				{ x: columnX - side * 4, y: centerY },
				"leader",
				{ groupId },
			);
			sheet.text(
				`chart:slice-label:${entry.slice.index}`,
				entry.text,
				left,
				top,
				SLICE_FONT,
				"ink",
				side > 0 ? "left" : "right",
				groupId,
			);
		}
	}
}

export function placePie(sheet: MarkSheet, diagram: ChartDiagram): void {
	const inner = diagram.donut ? PIE_RADIUS * DONUT_RATIO : 0;
	const outside = placeSlices(sheet, diagram, inner);
	balanceSides(outside);
	placeOutsideSliceLabels(sheet, outside);
}
