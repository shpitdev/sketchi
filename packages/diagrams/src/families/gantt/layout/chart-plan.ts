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
const NAME_GAP = 20;
const NAME_INDENT = 12;
const CORRIDOR_MARK_GAP = 2;
const NAME_MAX_WIDTH = 260;
const PHASE_MAX_WIDTH = 220;
export const HEADER_ROW_HEIGHT = 22;
export const TITLE_GAP = 14;
export const TODAY_ROW_HEIGHT = 18;
const MIN_PLOT_WIDTH = 640;
const MAX_ASPECT = 2.2;
export const BOTTOM_AXIS_ROWS = 16;

export const COLUMN_GAP = 16;

const PLOT_INSET = CORRIDOR_WIDTH + BAR_SIDE_CLEARANCE;

export interface Box {
	readonly left: number;
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
}

export function wrapped(text: string, width: number, fontSize: number): Measured {
	const single = measure(text, fontSize);
	return single.width <= width
		? single
		: measure(wrapTextToWidth(text, Math.max(1, width), fontSize), fontSize);
}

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

export interface GanttCaptions {
	readonly tasks: ReadonlyMap<string, string>;
	readonly phases: ReadonlyMap<string, string>;
	readonly today?: string;
}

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

export interface Choices {
	readonly forward: boolean;
	readonly clear: boolean;
}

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
	readonly indent: number;
	readonly columnLeft: number;
	readonly axis: GanttAxis;
	readonly axisLeft: number;
	readonly plotWidth: number;
	readonly todayX: number | undefined;
}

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
