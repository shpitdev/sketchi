import {
	formatGanttDay,
	ganttRows,
	ganttTaskSchedule,
	parseGanttDay,
	type GanttDiagram,
	type GanttSchedule,
	type GanttTask,
} from "./document";
import { type TimelineDiagram } from "../timeline/document";
import {
	CANVAS_SPEC_VERSION,
	estimateTextWidth,
	SKETCHI_DIAGRAM_PALETTE,
	wrapTextToWidth,
	CHART_SERIES_COLORS,
	type CanvasLineElement as LineSceneElement,
	type CanvasShapeElement as NodeSceneElement,
	type CanvasElement as SceneElement,
	type CanvasTextElement as TextSceneElement,
	type CanvasSpec,
} from "@sketchi/drawing";
import { LINE_HEIGHT, measure, type Measured } from "../measure-text";

import {
	GANTT_BAND_FONT_SIZE,
	GANTT_TICK_FONT_SIZE,
	GANTT_PLOT_WIDTH,
	ganttAxis,
	ganttBandLabels,
	type GanttAxis,
} from "./scale";
import { KINK_LENGTH, SIDE_DISTANCE, routeSegments, type RoutePoint } from "./routing";
import {
	BAR_CLEARANCE,
	BAR_SIDE_CLEARANCE,
	CORRIDOR_WIDTH,
	REPAIR_BUDGET,
	doublesBack,
	routeConflicts,
} from "./dependency-routes";
import {
	COLUMN_GAP,
	TODAY_CLEARANCE,
	crossingsOf,
	dependencyArrows,
	kinOf,
	placeAll,
	reorderArrivals,
	repairConflicts,
	round,
	startRouting,
	type Routing,
} from "./route-placement";

import { breakRulesUnderText } from "../../graph/scene-rules";
import { timelineCaptions } from "../timeline/captions";

export const GANTT_MARK_ROLE = "gantt-mark";

/**
 * A Gantt mark keeps its role only while it still reads as one: an unlabeled
 * bar, milestone or completed part on its gantt id.
 */
export function isStructurallyValidGanttMark(element: {
	readonly id: string;
	readonly nodeId: string;
	readonly icon?: unknown;
}): boolean {
	return (
		(element.nodeId.startsWith("gantt:task:") || element.nodeId.startsWith("gantt:progress:")) &&
		element.id === `node:${element.nodeId}` &&
		element.icon === undefined
	);
}

const PADDING = 40;
const TITLE_FONT = 20;
const LABEL_FONT = 14;
const CAPTION_FONT = 12;
const PHASE_FONT = 15;
const TODAY_FONT = 12;

const INK = SKETCHI_DIAGRAM_PALETTE.ink;
const MUTED_INK = SKETCHI_DIAGRAM_PALETTE.muted;
const GRID_COLOR = "#e6dfd2";
const ROW_RULE_COLOR = "#ebe4d8";
const BAND_GRID_COLOR = "#cbbfa9";
const AXIS_COLOR = "#8c826f";
const TODAY_COLOR = "#c0392b";
/** The completed part of a bar mixes this much ink into its color. */
const PROGRESS_SHADE = 0.35;

/** A task row; bars sit in its middle and dependencies run in the gutters between rows. */
const ROW_HEIGHT = 44;
/** Extra row height for the layouts tried when routes still meet, roomiest last. */
const ROOMY_ROWS = [12, 24];
const ROOMY_CONFLICTS = 4;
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
const HEADER_ROW_HEIGHT = 22;
const TITLE_GAP = 14;
const TODAY_ROW_HEIGHT = 18;
/** A short chart's plot narrows, down to this, to keep the chart no wider than this times its height. */
const MIN_PLOT_WIDTH = 640;
const MAX_ASPECT = 2.2;
/** Charts this tall repeat the axis under their rows. */
const BOTTOM_AXIS_ROWS = 16;
/**
 * A chart with more elements than this, counting every rule piece a label breaks,
 * reads as crowded, so it thins its rules: the repeated bottom axis, then
 * gridlines inside bands. A readability rule, well under the canvas's limit.
 */
const RULED_ELEMENT_BUDGET = 600;
/**
 * Laid out clear, the axis starts past the corridor and a bar's side clearance, so routes down it
 * keep clear of every mark; else it starts right after the corridor, as before.
 */
const PLOT_INSET = CORRIDOR_WIDTH + BAR_SIDE_CLEARANCE;

type Layer = "back" | "middle" | "front";

export interface Box {
	readonly left: number;
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
}

/** Wrap at word boundaries; words stay whole even when wider than the line. */
function wrapped(text: string, width: number, fontSize: number): Measured {
	const single = measure(text, fontSize);
	return single.width <= width
		? single
		: measure(wrapTextToWidth(text, Math.max(1, width), fontSize), fontSize);
}

class SceneBuilder {
	readonly elements: SceneElement[] = [];
	private readonly layers: Record<Layer, string[]> = { back: [], middle: [], front: [] };
	readonly textBoxes: Box[] = [];

	push(element: SceneElement, layer: Layer): void {
		this.elements.push(element);
		this.layers[layer].push(element.id);
	}

	zOrder(): string[] {
		return [...this.layers.back, ...this.layers.middle, ...this.layers.front];
	}

	text(
		id: string,
		value: Measured,
		left: number,
		top: number,
		fontSize: number,
		color: string,
		align: "center" | "left" | "right" = "left",
		extra: Partial<TextSceneElement> = {},
	): Box {
		const box = { left, top, right: left + value.width, bottom: top + value.height };
		this.push(
			{
				type: "text",
				id,
				x: round(left + value.width / 2),
				y: round(top + value.height / 2),
				text: value.text,
				fontSize,
				maxWidth: value.width,
				textAlign: align,
				textColor: color,
				...extra,
			} satisfies TextSceneElement,
			"front",
		);
		this.textBoxes.push(box);
		return box;
	}

	line(
		id: string,
		points: readonly RoutePoint[],
		style: Partial<LineSceneElement>,
		layer: Layer = "back",
	): void {
		const [first, second, ...rest] = points.map((point) => ({
			x: round(point.x),
			y: round(point.y),
		}));
		this.push(
			{
				type: "line",
				id,
				points: [first!, second!, ...rest],
				roughness: 0,
				strokeWidth: 1,
				...style,
			} satisfies LineSceneElement,
			layer,
		);
	}

	mark(
		nodeId: string,
		shape: NodeSceneElement["shape"],
		box: { x: number; y: number; width: number; height: number },
		label: string,
		style: Partial<NodeSceneElement>,
	): void {
		this.push(
			{
				type: "node",
				id: `node:${nodeId}`,
				nodeId,
				rendererRole: GANTT_MARK_ROLE,
				shape,
				// Edges round as the routes ending on them do, so every endpoint lands on its mark.
				x: round(box.x),
				y: round(box.y),
				width: round(round(box.x + box.width) - round(box.x)),
				height: round(round(box.y + box.height) - round(box.y)),
				label,
				roughness: 0,
				fillStyle: "solid",
				strokeWidth: 1,
				...style,
			} satisfies NodeSceneElement,
			"middle",
		);
	}

	breakRulesUnderText(
		isRule: (id: string) => boolean,
		boxes: readonly Box[] = this.textBoxes,
	): void {
		const replaced = breakRulesUnderText(this.elements, boxes, isRule);
		if (!replaced.size) return;
		const elements = this.elements.flatMap((element) => replaced.get(element.id) ?? [element]);
		this.elements.splice(0, this.elements.length, ...elements);
		for (const layer of Object.values(this.layers)) {
			const ids = layer.flatMap((id) => replaced.get(id)?.map((element) => element.id) ?? [id]);
			layer.splice(0, layer.length, ...ids);
		}
	}

	bounds(): Box {
		let left = Infinity;
		let top = Infinity;
		let right = -Infinity;
		let bottom = -Infinity;
		const include = (x0: number, y0: number, x1: number, y1: number) => {
			left = Math.min(left, x0);
			top = Math.min(top, y0);
			right = Math.max(right, x1);
			bottom = Math.max(bottom, y1);
		};
		for (const element of this.elements) {
			if (element.type === "line" || element.type === "arrow") {
				for (const point of element.points) include(point.x, point.y, point.x, point.y);
			} else if (element.type === "text") {
				const width = element.maxWidth ?? estimateTextWidth(element.text, element.fontSize);
				const height = element.text.split("\n").length * element.fontSize * LINE_HEIGHT;
				include(
					element.x - width / 2,
					element.y - height / 2,
					element.x + width / 2,
					element.y + height / 2,
				);
			} else {
				include(element.x, element.y, element.x + element.width, element.y + element.height);
			}
		}
		return { left, top, right, bottom };
	}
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

/** A color mixed toward ink, for the completed part of a bar. */
function shade(hex: string): string {
	const channel = (offset: number) => {
		const value = Number.parseInt(hex.slice(offset, offset + 2), 16);
		const ink = Number.parseInt(INK.slice(offset, offset + 2), 16);
		return Math.round(value + (ink - value) * PROGRESS_SHADE)
			.toString(16)
			.padStart(2, "0");
	};
	return `#${channel(1)}${channel(3)}${channel(5)}`;
}

/** The routing work one Gantt layout spent: deterministic, so tests can bound it. */
export interface GanttRoutingWork {
	/** Layouts tried: a crowded chart whose routes still meet is laid out again with roomier rows. */
	readonly layouts: number;
	/** Dependencies routed, rerouted ones included. */
	readonly placements: number;
	/** Search steps spent across every route. */
	readonly expansions: number;
	/** Routes that took the corridor fallback. */
	readonly corridors: number;
	/** Runs left through another route's arrowhead or along another route, in the layout kept. */
	readonly conflicts: number;
}

/** Lay out a Gantt chart deterministically: date axis, rows, bars, labels and dependencies. */
export function renderGanttDiagram(diagram: GanttDiagram): CanvasSpec {
	return layoutGanttDiagram(diagram).scene;
}

/** A layout tried, with how its routes read: how often they cross, and what else a reader would flag. */
interface LayoutTry {
	readonly scene: CanvasSpec;
	readonly work: GanttRoutingWork;
	readonly crossings: number;
	readonly findings: Findings;
	/** Whether every run keeps a bar's clearance from the marks it passes but doesn't connect to. */
	readonly clear: boolean;
}

/** What a reader would flag in a layout's routes, by kind. */
interface Findings {
	/** Runs through another's arrowhead or along another route. */
	readonly conflicts: number;
	/** Routes the search found no way for, drawn down the corridor. */
	readonly fallbacks: number;
	/** Routes that double back. */
	readonly detours: number;
	/** Short runs between turns, away from a route's ends. */
	readonly kinks: number;
	/** Zig-zags beside a route's ends. */
	readonly jogs: number;
	/** Runs beside the end of a bar a route doesn't connect to, closer than SIDE_DISTANCE. */
	readonly traces: number;
}

/**
 * A zig-zag's middle run shorter than JOG_LENGTH reads as a port jog within JOG_REACH of a route's
 * end: about 90 px in the delivered PNG, which draws the scene about twice its size.
 */
const JOG_LENGTH = 40;
const JOG_REACH = 46;
/** A forward layout may draw this many more findings of one kind than the earlier way, no more in all. */
const FINDING_TOLERANCE = 1;

/** What a reader would flag in a layout's routes. */
function findingsOf(
	routes: readonly { readonly from: string; readonly to: string; readonly points: RoutePoint[] }[],
	bars: readonly (readonly [string, Box])[],
	conflicts: number,
	fallbacks: WeakSet<RoutePoint[]>,
): Findings {
	let [detours, kinks, jogs, traces, corridor] = [0, 0, 0, 0, 0];
	for (const { from, to, points } of routes) {
		if (fallbacks.has(points)) corridor += 1;
		if (doublesBack(points)) detours += 1;
		const runs = routeSegments(points);
		const lengths = runs.map(({ from: a, to: b }) => Math.abs(b.x - a.x) + Math.abs(b.y - a.y));
		const total = lengths.reduce((sum, length) => sum + length, 0);
		let along = lengths[0] ?? 0;
		for (let index = 1; index < runs.length - 1; index += 1) {
			const length = lengths[index]!;
			const nearEnd = along <= JOG_REACH || total - along - length <= JOG_REACH;
			if (nearEnd && length < JOG_LENGTH) jogs += 1;
			else if (length < KINK_LENGTH) kinks += 1;
			along += length;
		}
		for (const { from: a, to: b } of runs) {
			if (Math.abs(a.x - b.x) >= 0.01) continue;
			for (const [id, box] of bars)
				if (
					id !== from &&
					id !== to &&
					Math.min(Math.abs(a.x - box.left), Math.abs(a.x - box.right)) < SIDE_DISTANCE - 0.01 &&
					Math.min(Math.max(a.y, b.y), box.bottom) - Math.max(Math.min(a.y, b.y), box.top) > 1
				)
					traces += 1;
		}
	}
	return { conflicts, fallbacks: corridor, detours, kinks, jogs, traces };
}

/**
 * Whether a forward layout reads no worse than the earlier one: its routes cross no more often,
 * and draw no more findings in all, and at most FINDING_TOLERANCE more of any one kind.
 */
function noWorse(forward: LayoutTry, earlier: LayoutTry): boolean {
	const kinds = Object.keys(forward.findings) as (keyof Findings)[];
	const total = (findings: Findings) => kinds.reduce((sum, kind) => sum + findings[kind], 0);
	return (
		forward.crossings <= earlier.crossings &&
		total(forward.findings) <= total(earlier.findings) &&
		kinds.every((kind) => forward.findings[kind] <= earlier.findings[kind] + FINDING_TOLERANCE)
	);
}

/**
 * Whether every run keeps BAR_SIDE_CLEARANCE beside, and BAR_CLEARANCE above and below, each bar
 * and diamond it passes but doesn't connect to.
 */
function keepsClear(
	routes: readonly { readonly from: string; readonly to: string; readonly points: RoutePoint[] }[],
	marks: ReadonlyMap<string, Box>,
): boolean {
	return routes.every(({ from, to, points }) =>
		routeSegments(points).every(({ from: a, to: b }) => {
			const vertical = Math.abs(a.x - b.x) < 0.01;
			return [...marks].every(([id, box]) => {
				if (id === from || id === to) return true;
				const shared = vertical
					? Math.min(Math.max(a.y, b.y), box.bottom) - Math.max(Math.min(a.y, b.y), box.top)
					: Math.min(Math.max(a.x, b.x), box.right) - Math.max(Math.min(a.x, b.x), box.left);
				if (shared <= 1) return true;
				const gap = vertical
					? Math.max(box.left - a.x, a.x - box.right)
					: Math.max(box.top - a.y, a.y - box.bottom);
				return gap >= (vertical ? BAR_SIDE_CLEARANCE : BAR_CLEARANCE) - 0.02;
			});
		}),
	);
}

/** Whether a layout's routes neither cross nor draw any finding. */
function clean(layout: LayoutTry): boolean {
	return layout.crossings === 0 && Object.values(layout.findings).every((count) => count === 0);
}

/** How a layout routes: with the forward choices or as before them, and clear of every mark or as before. */
interface Choices {
	readonly forward: boolean;
	readonly clear: boolean;
}
const FORWARD: Choices = { forward: true, clear: true };
const EARLIER: Choices = { forward: false, clear: false };
const EARLIER_CLEAR: Choices = { forward: false, clear: true };

/**
 * A Gantt chart's scene and the routing work its layout took. The chart is laid out forward first;
 * unless that layout reads clean, it is laid out the earlier way too, and again keeping clear of
 * every mark where that way runs too close to one. The forward layout is kept unless that earlier
 * one crosses less often or draws fewer findings. When the kept layout's routes still pass
 * another's arrowhead or lie along it, the chart is laid out again that way with roomier rows,
 * whose wider gutters hold more lanes, and the layout with the fewest such conflicts is kept.
 */
export function layoutGanttDiagram(diagram: GanttDiagram): {
	readonly scene: CanvasSpec;
	readonly work: GanttRoutingWork;
} {
	const tried: LayoutTry[] = [layoutAt(diagram, ROW_HEIGHT, FORWARD)];
	let best = tried[0]!;
	let choices = FORWARD;
	if (!clean(best)) {
		let earlier = layoutAt(diagram, ROW_HEIGHT, EARLIER);
		let earlierChoices = EARLIER;
		tried.push(earlier);
		if (!earlier.clear) {
			earlier = layoutAt(diagram, ROW_HEIGHT, EARLIER_CLEAR);
			earlierChoices = EARLIER_CLEAR;
			tried.push(earlier);
		}
		if (earlier.clear && !noWorse(best, earlier)) {
			best = earlier;
			choices = earlierChoices;
		}
	}
	for (const extra of ROOMY_ROWS) {
		// A few conflicts may clear with more room; a tangle of them would not, and costs a layout each.
		if (best.work.conflicts === 0 || best.work.conflicts > ROOMY_CONFLICTS) break;
		const roomier = layoutAt(diagram, ROW_HEIGHT + extra, choices);
		tried.push(roomier);
		if (roomier.work.conflicts < best.work.conflicts) best = roomier;
	}
	return {
		scene: best.scene,
		work: {
			layouts: tried.length,
			placements: tried.reduce((sum, { work }) => sum + work.placements, 0),
			expansions: tried.reduce((sum, { work }) => sum + work.expansions, 0),
			corridors: best.work.corridors,
			conflicts: best.work.conflicts,
		},
	};
}

/**
 * One layout of a chart at a row height. Laid out `forward`, routes keep SIDE_DISTANCE clear of
 * the bars they pass, drop onto a diamond's edge past a bar near its vertex, join an earlier
 * arrival's last run rather than double back, and hook back to their successor's start; else they
 * route as before those choices, which the forward layout must not do worse than. Laid out
 * `clear`, fallback routes down the corridor keep a bar's clearance from every mark too.
 */
function layoutAt(diagram: GanttDiagram, rowHeight: number, choices: Choices): LayoutTry {
	const chart = planChart(diagram, rowHeight, choices);
	const builder = new SceneBuilder();
	drawPhases(builder, chart);
	const markBoxes = drawTasks(builder, chart);
	const routing = startRouting(chart, markBoxes);
	placeAll(routing);
	reorderArrivals(routing);
	repairConflicts(routing);
	for (const arrow of dependencyArrows(routing)) builder.push(arrow, "front");
	// The bottom axis, drawn only when the budget allows, takes as many elements as the top one.
	const bottomAxisCount = axisCount(builder, chart, "top");
	const headerTop = drawTodayAndTitle(builder, chart);
	drawRules(builder, chart, markBoxes, headerTop, bottomAxisCount);
	return finishLayout(builder, routing);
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
function xOf(chart: Chart, day: number): number {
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

function planChart(diagram: GanttDiagram, rowHeight: number, { forward, clear }: Choices): Chart {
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

/** Each phase's name and span in the table. */
function drawPhases(builder: SceneBuilder, chart: Chart): void {
	for (const row of chart.rows) {
		if (row.kind !== "phase") continue;
		const { index, name, caption } = row.phase!;
		const middle = row.top + row.height / 2;
		const group = { groupIds: [`gantt:phase:${index}`] };
		builder.text(
			`gantt:phase:${index}`,
			name,
			chart.columnLeft,
			middle - name.height / 2,
			PHASE_FONT,
			INK,
			"left",
			group,
		);
		builder.text(
			`gantt:phase-caption:${index}`,
			caption,
			-COLUMN_GAP - caption.width,
			middle - caption.height / 2,
			CAPTION_FONT,
			MUTED_INK,
			"right",
			group,
		);
	}
}

/** Bars and milestones in the plot; names and dates in the table. Returns each task's mark. */
function drawTasks(builder: SceneBuilder, chart: Chart): Map<string, Box> {
	const markBoxes = new Map<string, Box>();
	for (const row of chart.rows) {
		if (row.kind !== "task") continue;
		const layout = row.task!;
		const { task, schedule, color, label, caption } = layout;
		const middle = row.top + row.height / 2;
		// A milestone marks the middle of its day, like Today. A bar draws at least MIN_BAR_WIDTH
		// wide, so a one-day task on a multi-year axis stays visible.
		const left = schedule.milestone
			? xOf(chart, schedule.start + 0.5) - MILESTONE_SIZE / 2
			: xOf(chart, schedule.start);
		const right = schedule.milestone
			? xOf(chart, schedule.start + 0.5) + MILESTONE_SIZE / 2
			: Math.max(xOf(chart, schedule.end), xOf(chart, schedule.start) + MIN_BAR_WIDTH);
		const nodeId = `gantt:task:${task.id}`;
		// A bar and its completed part move together, and a row's name and dates together, so a bar
		// dragged to new dates in Excalidraw leaves the table as it is.
		const group = { groupIds: [nodeId] };
		const cells = { groupIds: [`gantt:row:${task.id}`] };
		const markBox: Box = schedule.milestone
			? {
					left,
					right,
					top: middle - MILESTONE_SIZE / 2,
					bottom: middle + MILESTONE_SIZE / 2,
				}
			: { left, right, top: middle - BAR_HEIGHT / 2, bottom: middle + BAR_HEIGHT / 2 };
		markBoxes.set(task.id, markBox);
		builder.mark(
			nodeId,
			schedule.milestone ? "diamond" : "rectangle",
			{
				x: markBox.left,
				y: markBox.top,
				width: markBox.right - markBox.left,
				height: markBox.bottom - markBox.top,
			},
			task.label,
			schedule.milestone
				? { fillColor: INK, strokeColor: INK, ...group }
				: { fillColor: color, strokeColor: color, ...group },
		);
		// The completed part of a bar fills a darker shade of its color.
		const progress = task.progress ?? 0;
		const done = shade(color);
		const doneRight = markBox.left + ((markBox.right - markBox.left) * progress) / 100;
		if (!schedule.milestone && doneRight - markBox.left >= 1)
			builder.mark(
				`gantt:progress:${task.id}`,
				"rectangle",
				{
					x: markBox.left,
					y: markBox.top,
					width: doneRight - markBox.left,
					height: markBox.bottom - markBox.top,
				},
				`${task.label} · ${progress}%`,
				{ fillColor: done, strokeColor: done, ...group },
			);
		builder.text(
			`gantt:label:${task.id}`,
			label,
			chart.columnLeft + chart.indent,
			middle - label.height / 2,
			LABEL_FONT,
			INK,
			"left",
			cells,
		);
		builder.text(
			`gantt:caption:${task.id}`,
			caption,
			-COLUMN_GAP - caption.width,
			middle - caption.height / 2,
			CAPTION_FONT,
			MUTED_INK,
			"right",
			cells,
		);
	}
	return markBoxes;
}

/** The date axis above the rows, or below a tall chart when the budget allows. */
function drawAxis(builder: SceneBuilder, chart: Chart, side: "top" | "bottom"): void {
	const { axis, rowsTop, rowsBottom } = chart;
	const suffix = side === "top" ? "" : "-bottom";
	const tickTop = side === "top" ? rowsTop - HEADER_ROW_HEIGHT : rowsBottom;
	const bandTop = side === "top" ? tickTop - HEADER_ROW_HEIGHT : tickTop + HEADER_ROW_HEIGHT;
	axis.cells.forEach((cell, index) => {
		const text = measure(cell.label, GANTT_TICK_FONT_SIZE);
		builder.text(
			`gantt:tick${suffix}:${index}`,
			text,
			(xOf(chart, cell.start) + xOf(chart, cell.end)) / 2 - text.width / 2,
			tickTop + (HEADER_ROW_HEIGHT - text.height) / 2,
			GANTT_TICK_FONT_SIZE,
			MUTED_INK,
			"center",
		);
	});
	axis.bands.forEach((band, index) => {
		const room = xOf(chart, band.end) - xOf(chart, band.start) - 8;
		const label = ganttBandLabels(band)
			.map((text) => measure(text, GANTT_BAND_FONT_SIZE))
			.find((text) => text.width <= room);
		if (label)
			builder.text(
				`gantt:band${suffix}:${index}`,
				label,
				(xOf(chart, band.start) + xOf(chart, band.end)) / 2 - label.width / 2,
				bandTop + (HEADER_ROW_HEIGHT - label.height) / 2,
				GANTT_BAND_FONT_SIZE,
				INK,
				"center",
			);
		if (index > 0)
			builder.line(
				`gantt:band-edge${suffix}:${index}`,
				[
					{ x: xOf(chart, band.start), y: bandTop + 3 },
					{ x: xOf(chart, band.start), y: bandTop + HEADER_ROW_HEIGHT - 3 },
				],
				{ strokeColor: BAND_GRID_COLOR },
			);
	});
	builder.line(
		`gantt:axis${suffix}`,
		[
			{ x: xOf(chart, axis.start), y: side === "top" ? rowsTop : rowsBottom },
			{ x: chart.plotWidth, y: side === "top" ? rowsTop : rowsBottom },
		],
		{ strokeColor: AXIS_COLOR },
	);
}

/** Draw an axis, and count the elements it took. */
function axisCount(builder: SceneBuilder, chart: Chart, side: "top" | "bottom"): number {
	const before = builder.elements.length;
	drawAxis(builder, chart, side);
	return builder.elements.length - before;
}

/** Today named above the axis, and the title above that. Returns where the header starts. */
function drawTodayAndTitle(builder: SceneBuilder, chart: Chart): number {
	const { axis, todayX, plotWidth, columnLeft } = chart;
	let headerTop = chart.rowsTop - 2 * HEADER_ROW_HEIGHT;
	if (todayX !== undefined) {
		const caption = measure(chart.captions.today ?? "Today", TODAY_FONT);
		headerTop -= TODAY_ROW_HEIGHT;
		builder.text(
			"gantt:today-label",
			caption,
			Math.min(
				Math.max(todayX - caption.width / 2, xOf(chart, axis.start)),
				Math.max(xOf(chart, axis.start), plotWidth - caption.width),
			),
			headerTop + (TODAY_ROW_HEIGHT - caption.height) / 2,
			TODAY_FONT,
			TODAY_COLOR,
			"center",
		);
	}
	const title = wrapped(chart.diagram.title, Math.max(plotWidth - columnLeft, 360), TITLE_FONT);
	builder.text(
		"gantt:title",
		title,
		columnLeft,
		headerTop - TITLE_GAP - title.height,
		TITLE_FONT,
		INK,
		"left",
	);
	return headerTop;
}

/** Which rules a chart draws: gridlines at these days, rules between rows, and the bottom axis. */
interface RulePlan {
	readonly grid: readonly number[];
	readonly bottom: boolean;
	readonly rowRules: boolean;
}

function verticalRule(
	id: string,
	x: number,
	top: number,
	bottom: number,
	style: Partial<LineSceneElement>,
): LineSceneElement {
	return {
		type: "line",
		id,
		points: [
			{ x: round(x), y: round(top) },
			{ x: round(x), y: round(bottom) },
		],
		roughness: 0,
		strokeWidth: 1,
		...style,
	};
}

function rulesFor(
	chart: Chart,
	plan: RulePlan,
	bandEdges: ReadonlySet<number>,
	headerTop: number,
): LineSceneElement[] {
	const { rows, rowsTop, rowsBottom, columnLeft, plotWidth, todayX } = chart;
	const gridTop = rowsTop - HEADER_ROW_HEIGHT;
	const gridBottom = plan.bottom ? rowsBottom + HEADER_ROW_HEIGHT : rowsBottom;
	return [
		// Rules between rows, from the table across the plot, so each name reads against its bar.
		...(plan.rowRules
			? [...rows.slice(1).map((row) => row.top), rowsBottom].map((y, index): LineSceneElement => ({
					type: "line",
					id: `gantt:row-rule:${index}`,
					points: [
						{ x: round(columnLeft), y: round(y) },
						{ x: round(plotWidth), y: round(y) },
					],
					roughness: 0,
					strokeWidth: 1,
					strokeColor: ROW_RULE_COLOR,
				}))
			: []),
		...plan.grid.map((day) =>
			verticalRule(`gantt:grid:${formatGanttDay(day)}`, xOf(chart, day), gridTop, gridBottom, {
				strokeColor: bandEdges.has(day) ? BAND_GRID_COLOR : GRID_COLOR,
			}),
		),
		...(todayX === undefined
			? []
			: [
					verticalRule("gantt:today", todayX, headerTop + TODAY_ROW_HEIGHT, gridBottom, {
						strokeColor: TODAY_COLOR,
						strokeStyle: "dashed",
					}),
				]),
	];
}

function isTodayRule(id: string): boolean {
	return id === "gantt:today";
}

/** What Today breaks around: every text, and every bar and diamond too when `aroundMarks`. */
function todayMasks(builder: SceneBuilder, markMasks: readonly Box[], aroundMarks: boolean): Box[] {
	return aroundMarks ? [...builder.textBoxes, ...markMasks] : builder.textBoxes;
}

/*
 * Rules break around every label they pass behind, and a chart past
 * RULED_ELEMENT_BUDGET elements reads as crowded. Take the richest plan within it: every
 * tick's gridline and the bottom axis on a tall chart; then fewer.
 */
function drawRules(
	builder: SceneBuilder,
	chart: Chart,
	markBoxes: ReadonlyMap<string, Box>,
	headerTop: number,
	bottomAxisCount: number,
): void {
	const { axis } = chart;
	const bandEdges = new Set([axis.start, axis.end, ...axis.bands.map((band) => band.start)]);
	const tickDays = [...axis.cells.map((cell) => cell.start), axis.end];
	const wantsBottom = chart.taskRows >= BOTTOM_AXIS_ROWS;
	const plans: RulePlan[] = [true, false].flatMap((rowRules) =>
		[
			{ grid: tickDays, bottom: wantsBottom },
			{ grid: tickDays, bottom: false },
			{ grid: tickDays.filter((day) => bandEdges.has(day)), bottom: wantsBottom },
			{ grid: tickDays.filter((day) => bandEdges.has(day)), bottom: false },
			{ grid: [axis.start, axis.end], bottom: false },
		].map((plan) => ({ ...plan, rowRules })),
	);
	// Today breaks around every bar and diamond too, unless that alone would overflow the scene.
	const markMasks = [...markBoxes.values()].map((box) => ({
		left: box.left - TODAY_CLEARANCE,
		right: box.right + TODAY_CLEARANCE,
		top: box.top - 1,
		bottom: box.bottom + 1,
	}));
	const [plan, todayAroundMarks] = [true, false]
		.flatMap((aroundMarks) => plans.map((candidate) => [candidate, aroundMarks] as const))
		.find(([candidate, aroundMarks]) => {
			const rules = rulesFor(chart, candidate, bandEdges, headerTop);
			const pieces = new Map([
				...breakRulesUnderText(rules, builder.textBoxes, (id) => !isTodayRule(id)),
				...breakRulesUnderText(rules, todayMasks(builder, markMasks, aroundMarks), isTodayRule),
			]);
			const count = rules.reduce((sum, rule) => sum + (pieces.get(rule.id)?.length ?? 1), 0);
			return (
				builder.elements.length + count + (candidate.bottom ? bottomAxisCount : 0) <=
				RULED_ELEMENT_BUDGET
			);
		}) ?? [plans.at(-1)!, false];
	if (plan.bottom) drawAxis(builder, chart, "bottom");
	for (const rule of rulesFor(chart, plan, bandEdges, headerTop))
		builder.push(rule, isTodayRule(rule.id) ? "middle" : "back");

	builder.breakRulesUnderText(
		(id) =>
			id.startsWith("gantt:grid:") ||
			id.startsWith("gantt:row-rule:") ||
			id.startsWith("gantt:axis") ||
			id.startsWith("gantt:band-edge"),
	);
	// Today passes behind every bar and diamond as well as every text, so it never meets a label.
	builder.breakRulesUnderText(isTodayRule, todayMasks(builder, markMasks, todayAroundMarks));
}

/** The scene moved to its padding, with how its routes read and the routing work they took. */
function finishLayout(builder: SceneBuilder, routing: Routing): LayoutTry {
	const { diagram } = routing.chart;
	const { placed, dependencies } = routing;
	const box = builder.bounds();
	const dx = PADDING - box.left;
	const dy = PADDING - box.top;
	const shift = (point: RoutePoint) => ({ x: round(point.x + dx), y: round(point.y + dy) });
	const elements = builder.elements.map((element): SceneElement => {
		if (element.type === "line") {
			const [a, b, ...rest] = element.points.map(shift);
			return { ...element, points: [a!, b!, ...rest] };
		}
		if (element.type === "arrow") {
			const [a, ...rest] = element.points.map(shift);
			return { ...element, points: [a!, ...rest] };
		}
		return { ...element, x: round(element.x + dx), y: round(element.y + dy) };
	});
	const conflicted = placed.reduce(
		(sum, points, index) =>
			sum +
			placed.reduce(
				(pairs, other, at) =>
					at === index
						? pairs
						: pairs + routeConflicts(points!, other!, kinOf(routing, index, at), true),
				0,
			),
		0,
	);
	const routes = placed.map((points, index) => ({ ...dependencies[index]!, points: points! }));
	return {
		scene: {
			kind: "canvas",
			version: CANVAS_SPEC_VERSION,
			diagramId: diagram.id,
			title: diagram.title,
			width: Math.ceil(box.right - box.left + PADDING * 2),
			height: Math.ceil(box.bottom - box.top + PADDING * 2),
			accentColor: diagram.style.accentColor,
			backgroundColor: diagram.style.backgroundColor,
			elements,
			layers: [],
			layouts: [],
			zOrder: builder.zOrder(),
		},
		crossings: placed.reduce((sum, _, index) => sum + crossingsOf(routing, index), 0) / 2,
		findings: findingsOf(routes, routing.bars, conflicted, routing.fallbacks),
		clear: keepsClear(routes, routing.markBoxes),
		work: {
			layouts: 1,
			placements: routing.placements,
			expansions:
				routing.chartBudget -
				routing.budget.remaining +
				REPAIR_BUDGET -
				routing.repairBudget.remaining +
				routing.kinkChartBudget -
				routing.kinkBudget.remaining +
				routing.joinChartBudget -
				routing.joinBudget.remaining,
			corridors: routing.corridors,
			conflicts: conflicted,
		},
	};
}

export type { GanttAxis };
