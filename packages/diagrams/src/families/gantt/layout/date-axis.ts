// @effect-diagnostics globalDate:off -- UTC calendar arithmetic uses an explicit epoch value, not the host clock.
import { estimateTextWidth } from "@sketchi/drawing";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

type GanttTickUnit = "day" | "week" | "month" | "quarter" | "year";

export interface GanttAxisCell {
	readonly start: number;
	readonly end: number;
	readonly label: string;
}

export interface GanttAxis {
	readonly unit: GanttTickUnit;
	readonly step: number;
	readonly start: number;
	readonly end: number;
	readonly pxPerDay: number;
	readonly cells: readonly GanttAxisCell[];
	readonly bands: readonly GanttAxisCell[];
}

export const GANTT_TICK_FONT_SIZE = 12;
export const GANTT_BAND_FONT_SIZE = 13;
const TICK_LABEL_PAD = 8;
export const GANTT_PLOT_WIDTH = 960;
const MAX_PX_PER_DAY = 56;
const MAX_CELLS = 36;

interface Calendar {
	readonly year: number;
	/** 1–12. */
	readonly month: number;
	readonly day: number;
	/** 0 Monday … 6 Sunday. */
	readonly weekday: number;
}

function calendar(day: number): Calendar {
	const date = new Date(day * 86_400_000);
	return {
		year: date.getUTCFullYear(),
		month: date.getUTCMonth() + 1,
		day: date.getUTCDate(),
		weekday: (date.getUTCDay() + 6) % 7,
	};
}

function dayOf(year: number, month: number, day = 1): number {
	// Date.UTC reads years 0–99 as 1900–1999; setUTCFullYear keeps them.
	const date = new Date(0);
	date.setUTCFullYear(year, month - 1, day);
	return Math.round(date.getTime() / 86_400_000);
}

const TICKS: readonly { readonly unit: GanttTickUnit; readonly step: number }[] = [
	{ unit: "day", step: 1 },
	{ unit: "week", step: 1 },
	{ unit: "month", step: 1 },
	{ unit: "quarter", step: 1 },
	{ unit: "year", step: 1 },
	{ unit: "year", step: 2 },
	{ unit: "year", step: 5 },
	{ unit: "year", step: 10 },
	{ unit: "year", step: 20 },
	{ unit: "year", step: 25 },
	{ unit: "year", step: 50 },
];

function floorTo(day: number, unit: GanttTickUnit, step: number): number {
	const date = calendar(day);
	switch (unit) {
		case "day":
			return day;
		case "week":
			return day - date.weekday;
		case "month":
			return dayOf(date.year, date.month);
		case "quarter":
			return dayOf(date.year, date.month - ((date.month - 1) % 3));
		case "year":
			return dayOf(date.year - (((date.year % step) + step) % step), 1);
	}
}

function next(day: number, unit: GanttTickUnit, step: number): number {
	const date = calendar(day);
	switch (unit) {
		case "day":
			return day + 1;
		case "week":
			return day + 7;
		case "month":
			return dayOf(date.year, date.month + 1);
		case "quarter":
			return dayOf(date.year, date.month + 3);
		case "year":
			return dayOf(date.year + step, 1);
	}
}

function cellLabel(day: number, unit: GanttTickUnit, step: number): string {
	const date = calendar(day);
	switch (unit) {
		case "day":
			return String(date.day);
		case "week":
			return `${MONTHS[date.month - 1]} ${date.day}`;
		case "month":
			return MONTHS[date.month - 1]!;
		case "quarter":
			return `Q${Math.floor((date.month - 1) / 3) + 1}`;
		case "year":
			return step === 1 ? String(date.year) : `${date.year}–${String(date.year + step - 1)}`;
	}
}

function cellsOf(
	start: number,
	end: number,
	unit: GanttTickUnit,
	step: number,
	label: (day: number) => string,
	limit = Infinity,
): GanttAxisCell[] | undefined {
	const cells: GanttAxisCell[] = [];
	for (let day = floorTo(start, unit, step); day < end;) {
		if (cells.length >= limit) return undefined;
		const after = next(day, unit, step);
		cells.push({ start: day, end: after, label: label(day) });
		day = after;
	}
	return cells;
}

export function ganttAxis(start: number, end: number, width = GANTT_PLOT_WIDTH): GanttAxis {
	const last = Math.max(end, start + 1);
	for (const { unit, step } of TICKS) {
		// Only the coarsest tick may run past the cells an axis can label, or past their labels' room:
		// a valid plan spans at most a century, which half-century cells label on any plot 640 px wide.
		const coarsest = unit === "year" && step === 50;
		const cells = cellsOf(
			start,
			last,
			unit,
			step,
			(day) => cellLabel(day, unit, step),
			coarsest ? Infinity : MAX_CELLS,
		);
		if (!cells) continue;
		const axisStart = cells[0]!.start;
		const axisEnd = cells.at(-1)!.end;
		const pxPerDay = Math.min(MAX_PX_PER_DAY, width / (axisEnd - axisStart));
		const fits = cells.every(
			(cell) =>
				estimateTextWidth(cell.label, GANTT_TICK_FONT_SIZE) + TICK_LABEL_PAD <=
				(cell.end - cell.start) * pxPerDay,
		);
		if (!fits && !coarsest) continue;
		const bands =
			(unit === "year"
				? []
				: unit === "day"
					? cellsOf(
							axisStart,
							axisEnd,
							"month",
							1,
							(day) => `${MONTHS[calendar(day).month - 1]} ${calendar(day).year}`,
						)
					: cellsOf(axisStart, axisEnd, "year", 1, (day) => String(calendar(day).year))) ?? [];
		return {
			unit,
			step,
			start: axisStart,
			end: axisEnd,
			pxPerDay,
			cells,
			bands: bands.map((band) => ({
				start: Math.max(band.start, axisStart),
				end: Math.min(band.end, axisEnd),
				label: band.label,
			})),
		};
	}
	throw new Error("unreachable: half-century ticks always fit");
}

export function ganttBandLabels(band: GanttAxisCell): readonly string[] {
	const month = /^([A-Z][a-z]{2}) \d{4}$/u.exec(band.label);
	if (month) return [band.label, month[1]!];
	return /^\d{4}$/u.test(band.label) ? [band.label, `’${band.label.slice(2)}`] : [band.label];
}
