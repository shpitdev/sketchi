import {
	formatGanttDay,
	ganttRows,
	ganttTaskSchedule,
	parseGanttDay,
	type GanttDiagram,
	type GanttSchedule,
	type GanttTask,
} from "../document";
import { type TimelineDiagram } from "../../timeline/document";
import { timelineCaptions } from "../../timeline/captions";
import { CHART_SERIES_COLORS, wrapTextToWidth } from "@sketchi/drawing";
import { LINE_HEIGHT, measure, type Measured } from "../../measure-text";
import { GANTT_PLOT_WIDTH, ganttAxis, type GanttAxis } from "./date-axis";
import { BAR_SIDE_CLEARANCE, CORRIDOR_WIDTH } from "./dependency-routes/corridor-route";

export const PADDING = 40;
export const TITLE_FONT = 20;
export const LABEL_FONT = 14;
export const CAPTION_FONT = 12;
export const PHASE_FONT = 15;

const ROW_PAD = 8;
const PHASE_ROW_HEIGHT = 40;
const BAR_HEIGHT = 22;
const MILESTONE_SIZE = 26;
export const GANTT_MIN_BAR_WIDTH = 2;
const MIN_BAR_WIDTH = GANTT_MIN_BAR_WIDTH;
const CAPTION_GAP = 10;
/** Names end at least this far left of the date column. */
const NAME_GAP = 20;
/** Under a phase header, task names sit this far in from its name. */
const NAME_INDENT = 12;
/** Marks keep at least this far right of the corridor's last column. */
const CORRIDOR_MARK_GAP = 2;
/** Task names wrap at word boundaries past this width, phase names past this one. */
const NAME_MAX_WIDTH = 260;
const PHASE_MAX_WIDTH = 220;
export const HEADER_ROW_HEIGHT = 22;
export const TITLE_GAP = 14;
export const TODAY_ROW_HEIGHT = 18;
/** A short chart's plot narrows, down to this, to keep the chart no wider than this times its height. */
const MIN_PLOT_WIDTH = 640;
const MAX_ASPECT = 2.2;
/** Charts this tall repeat the axis under their rows. */
export const BOTTOM_AXIS_ROWS = 16;

/** The date column ends this far left of the plot. */
export const COLUMN_GAP = 16;

/**
 * Laid out clear, the axis starts past the corridor and a bar's side clearance, so routes down it
 * keep clear of every mark; else it starts right after the corridor, as before.
 */
const PLOT_INSET = CORRIDOR_WIDTH + BAR_SIDE_CLEARANCE;

export interface Box {
	readonly left: number;
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
}

/** Wrap at word boundaries; words stay whole even when wider than the line. */
export function wrapped(text: string, width: number, fontSize: number): Measured {
	const single = measure(text, fontSize);
	return single.width <= width
		? single
		: measure(wrapTextToWidth(text, Math.max(1, width), fontSize), fontSize);
}

/** A phase's span: from its first task's start to its last task's end. */
interface PhaseSpan {
	readonly index: number;
	readonly name: string;
	readonly start: number;
	readonly end: number;
}

function phaseSpans(
	diagram: GanttDiagram,
	schedules: ReadonlyMap<string, GanttSchedule>,
): PhaseSpan[] {
	return ganttRows(diagram).flatMap((group, index) => {
		if (group.phase === undefined) return [];
		const spans = group.tasks.map((task) => schedules.get(task.id)!);
		return [
			{
				index,
				name: group.phase,
				start: Math.min(...spans.map((span) => span.start)),
				end: Math.max(...spans.map((span) => Math.max(span.end, span.start + 1))),
			},
		];
	});
}

/** The date text a Gantt chart draws: per task, per phase, and for Today. */
export interface GanttCaptions {
	readonly tasks: ReadonlyMap<string, string>;
	readonly phases: ReadonlyMap<string, string>;
	readonly today?: string;
}

/**
 * Date captions in the timeline's style (`Mar 2–6, 2026`, `Mar 30`), one per
 * task and phase, with the year where it first appears and where it changes.
 */
export function ganttCaptions(diagram: GanttDiagram): GanttCaptions {
	const schedules = new Map(diagram.tasks.map((task) => [task.id, ganttTaskSchedule(task)!]));
	const spans = phaseSpans(diagram, schedules);
	const phaseKey = (index: number) => `\u0000phase:${index}`;
	const event = (id: string, label: string, start: number, end: number) => ({
		id,
		label,
		date: formatGanttDay(start),
		...(end - start > 1 ? { end: formatGanttDay(end - 1) } : {}),
	});
	const timeline: TimelineDiagram = {
		id: diagram.id,
		title: diagram.title,
		type: "timeline",
		events: [
			...spans.map((phase) => event(phaseKey(phase.index), phase.name, phase.start, phase.end)),
			...diagram.tasks.map((task) => {
				const schedule = schedules.get(task.id)!;
				return event(task.id, task.label, schedule.start, schedule.end);
			}),
		],
		...(diagram.today ? { today: diagram.today } : {}),
		style: diagram.style,
	};
	const captions = timelineCaptions(timeline);
	// Rows are read one at a time, so a plan across years states the year in every caption.
	const years = new Set(
		timeline.events.flatMap((event) =>
			[event.date, event.end].flatMap((day) => (day === undefined ? [] : [day.slice(0, 4)])),
		),
	);
	const caption = (id: string) => {
		if (years.size < 2) return captions.events.get(id) ?? "";
		const event = timeline.events.find((entry) => entry.id === id)!;
		return timelineCaptions({ ...timeline, events: [event] }).events.get(id) ?? "";
	};
	return {
		tasks: new Map(
			diagram.tasks.map((task) => {
				const dates = caption(task.id);
				return [task.id, task.progress === undefined ? dates : `${dates} · ${task.progress}%`];
			}),
		),
		phases: new Map(spans.map((phase) => [phase.name, caption(phaseKey(phase.index))])),
		...(captions.today ? { today: captions.today } : {}),
	};
}

interface TaskLayout {
	readonly task: GanttTask;
	readonly schedule: GanttSchedule;
	readonly color: string;
	readonly label: Measured;
	readonly caption: Measured;
	readonly height: number;
}

export interface Row {
	readonly kind: "phase" | "task";
	readonly top: number;
	readonly height: number;
	readonly task?: TaskLayout;
	readonly phase?: { readonly index: number; readonly name: Measured; readonly caption: Measured };
}

/** How a layout routes: with the forward choices or as before them, and clear of every mark or as before. */
export interface Choices {
	readonly forward: boolean;
	readonly clear: boolean;
}

/** A chart's rows, table column and date axis at one row height: what its marks and routes are placed against. */
export interface Chart {
	readonly diagram: GanttDiagram;
	readonly forward: boolean;
	readonly clear: boolean;
	readonly schedules: ReadonlyMap<string, GanttSchedule>;
	readonly captions: GanttCaptions;
	readonly rows: readonly Row[];
	readonly rowsTop: number;
	readonly rowsBottom: number;
	readonly taskRows: number;
	/** How far task names indent under phase headers. */
	readonly indent: number;
	readonly columnLeft: number;
	readonly axis: GanttAxis;
	/** Where the axis starts in the plot. */
	readonly axisLeft: number;
	readonly plotWidth: number;
	readonly todayX: number | undefined;
}

/** Where a day starts on a chart's plot. */
export function xOf(chart: Chart, day: number): number {
	return chart.axisLeft + (day - chart.axis.start) * chart.axis.pxPerDay;
}

function taskLayout(
	task: GanttTask,
	color: string,
	schedule: GanttSchedule,
	caption: string,
	rowHeight: number,
): TaskLayout {
	const label = wrapped(task.label, NAME_MAX_WIDTH, LABEL_FONT);
	return {
		task,
		schedule,
		color,
		label,
		caption: measure(caption, CAPTION_FONT),
		height: Math.max(rowHeight, label.height + 2 * ROW_PAD),
	};
}

/** Rows top to bottom, under their phase headers, and where the last one ends. */
function chartRows(
	diagram: GanttDiagram,
	rowHeight: number,
	schedules: ReadonlyMap<string, GanttSchedule>,
	captions: GanttCaptions,
): { readonly rows: Row[]; readonly bottom: number } {
	const rows: Row[] = [];
	let y = 0;
	ganttRows(diagram).forEach((group, groupIndex) => {
		const color = CHART_SERIES_COLORS[groupIndex % CHART_SERIES_COLORS.length]!;
		if (group.phase !== undefined) {
			const name = wrapped(group.phase, PHASE_MAX_WIDTH, PHASE_FONT);
			const caption = measure(captions.phases.get(group.phase)!, CAPTION_FONT);
			const height = Math.max(PHASE_ROW_HEIGHT, name.height + 2 * ROW_PAD);
			rows.push({ kind: "phase", top: y, height, phase: { index: groupIndex, name, caption } });
			y += height;
		}
		for (const task of group.tasks) {
			const layout = taskLayout(
				task,
				color,
				schedules.get(task.id)!,
				captions.tasks.get(task.id)!,
				rowHeight,
			);
			rows.push({ kind: "task", top: y, height: layout.height, task: layout });
			y += layout.height;
		}
	});
	return { rows, bottom: y };
}

export function planChart(
	diagram: GanttDiagram,
	rowHeight: number,
	{ forward, clear }: Choices,
): Chart {
	const inset = clear ? PLOT_INSET : CORRIDOR_WIDTH;
	const schedules = new Map(diagram.tasks.map((task) => [task.id, ganttTaskSchedule(task)!]));
	const today = diagram.today === undefined ? undefined : parseGanttDay(diagram.today);
	const all = [...schedules.values()];
	const first = Math.min(...all.map((schedule) => schedule.start), today ?? Infinity);
	const last = Math.max(
		...all.map((schedule) => (schedule.milestone ? schedule.start + 1 : schedule.end)),
		today === undefined ? -Infinity : today + 1,
	);
	const captions = ganttCaptions(diagram);
	const { rows, bottom: rowsBottom } = chartRows(diagram, rowHeight, schedules, captions);
	const rowsTop = 0;
	const taskRows = rows.filter((row) => row.kind === "task").length;
	/*
	 * A table left of the plot names every row, so the plot holds only bars, diamonds and the
	 * dependencies between them: a name column, indented under phase headers, and a date column
	 * ending just before the plot. A phase's header row names it and states its span.
	 */
	const indent = rows.some((row) => row.kind === "phase") ? NAME_INDENT : 0;
	const namesWidth = Math.max(...rows.map((row) => (row.task ? indent + row.task.label.width : 0)));
	const datesWidth = Math.max(
		...rows.map((row) => (row.task ? row.task.caption : row.phase!.caption).width),
	);
	const columnWidth = Math.max(
		namesWidth + NAME_GAP + datesWidth,
		...rows.map((row) =>
			row.phase ? row.phase.name.width + CAPTION_GAP + row.phase.caption.width : 0,
		),
	);
	const columnLeft = -COLUMN_GAP - columnWidth;
	// A short chart narrows its plot, so the chart stays no wider than MAX_ASPECT times its height.
	const height =
		Math.ceil(diagram.title.length ? TITLE_FONT * LINE_HEIGHT : 0) +
		TITLE_GAP +
		(today === undefined ? 0 : TODAY_ROW_HEIGHT) +
		2 * HEADER_ROW_HEIGHT +
		rowsBottom +
		(taskRows >= BOTTOM_AXIS_ROWS ? 2 * HEADER_ROW_HEIGHT : 0) +
		2 * PADDING;
	const axis = ganttAxis(
		first,
		last,
		Math.max(
			MIN_PLOT_WIDTH,
			Math.min(
				GANTT_PLOT_WIDTH,
				MAX_ASPECT * height - 2 * PADDING - columnWidth - COLUMN_GAP - inset,
			),
		),
	);
	// The axis starts a corridor's width into the plot, so dependencies can always pass left of every
	// mark: further still when a milestone in the axis's first days would reach into it.
	const overhang = Math.max(
		0,
		...all.map((schedule) =>
			schedule.milestone
				? MILESTONE_SIZE / 2 +
					CORRIDOR_MARK_GAP -
					(schedule.start + 0.5 - axis.start) * axis.pxPerDay
				: 0,
		),
	);
	const axisLeft = inset + overhang;
	return {
		diagram,
		forward,
		clear,
		schedules,
		captions,
		rows,
		rowsTop,
		rowsBottom,
		taskRows,
		indent,
		columnLeft,
		axis,
		axisLeft,
		plotWidth: axisLeft + (axis.end - axis.start) * axis.pxPerDay,
		todayX: today === undefined ? undefined : axisLeft + (today + 0.5 - axis.start) * axis.pxPerDay,
	};
}

export function taskMarkBoxes(chart: Chart): Map<string, Box> {
	const markBoxes = new Map<string, Box>();
	for (const row of chart.rows) {
		if (row.kind !== "task") continue;
		const { task, schedule } = row.task!;
		const middle = row.top + row.height / 2;
		// A milestone marks the middle of its day, like Today. A bar draws at least MIN_BAR_WIDTH
		// wide, so a one-day task on a multi-year axis stays visible.
		const left = schedule.milestone
			? xOf(chart, schedule.start + 0.5) - MILESTONE_SIZE / 2
			: xOf(chart, schedule.start);
		const right = schedule.milestone
			? xOf(chart, schedule.start + 0.5) + MILESTONE_SIZE / 2
			: Math.max(xOf(chart, schedule.end), xOf(chart, schedule.start) + MIN_BAR_WIDTH);
		const markBox: Box = schedule.milestone
			? {
					left,
					right,
					top: middle - MILESTONE_SIZE / 2,
					bottom: middle + MILESTONE_SIZE / 2,
				}
			: { left, right, top: middle - BAR_HEIGHT / 2, bottom: middle + BAR_HEIGHT / 2 };
		markBoxes.set(task.id, markBox);
	}
	return markBoxes;
}
