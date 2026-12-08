import { formatGanttDay, type GanttDiagram } from "./document";
import {
	CANVAS_SPEC_VERSION,
	estimateTextWidth,
	SKETCHI_DIAGRAM_PALETTE,
	type CanvasConnectorElement as ArrowSceneElement,
	type CanvasLineElement as LineSceneElement,
	type CanvasShapeElement as NodeSceneElement,
	type CanvasElement as SceneElement,
	type CanvasTextElement as TextSceneElement,
	type CanvasSpec,
} from "@sketchi/drawing";
import { LINE_HEIGHT, measure, type Measured } from "../measure-text";
import { breakRulesUnderText } from "../lines-under-text";
import { ROUTE_APPROACH, ROUTE_VERTICAL_APPROACH } from "../orthogonal-routes/search-grid";
import type { RoutePoint } from "../orthogonal-routes/route-types";
import { GANTT_BAND_FONT_SIZE, GANTT_TICK_FONT_SIZE, ganttBandLabels } from "./layout/date-axis";
import {
	BOTTOM_AXIS_ROWS,
	CAPTION_FONT,
	COLUMN_GAP,
	HEADER_ROW_HEIGHT,
	LABEL_FONT,
	PADDING,
	PHASE_FONT,
	TITLE_FONT,
	TITLE_GAP,
	TODAY_ROW_HEIGHT,
	wrapped,
	xOf,
	type Box,
	type Chart,
} from "./layout/chart-plan";
import { layoutGanttDiagram, type GanttLayout } from "./layout/layout-search";
import { TODAY_CLEARANCE } from "./layout/dependency-routes/open-entries";
import type { DependencyRoute } from "./layout/dependency-routes/routing-state";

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

/**
 * A chart with more elements than this, counting every rule piece a label breaks,
 * reads as crowded, so it thins its rules: the repeated bottom axis, then
 * gridlines inside bands. A readability rule, well under the canvas's limit.
 */
const RULED_ELEMENT_BUDGET = 600;

const ARROW_COLOR = "#5c5345";

type Layer = "back" | "middle" | "front";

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

/** Lay out a Gantt chart deterministically: date axis, rows, bars, labels and dependencies. */
export function renderGanttDiagram(diagram: GanttDiagram): CanvasSpec {
	return drawGanttScene(layoutGanttDiagram(diagram));
}

export function drawGanttScene({ chart, markBoxes, routes }: GanttLayout): CanvasSpec {
	const builder = new SceneBuilder();
	drawPhases(builder, chart);
	drawTasks(builder, chart, markBoxes);
	for (const arrow of dependencyArrows(routes)) builder.push(arrow, "front");
	// The bottom axis, drawn only when the budget allows, takes as many elements as the top one.
	const bottomAxisCount = axisCount(builder, chart, "top");
	const headerTop = drawTodayAndTitle(builder, chart);
	drawRules(builder, chart, markBoxes, headerTop, bottomAxisCount);
	return paddedScene(builder, chart.diagram);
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

/** Bars and milestones in the plot; names and dates in the table. */
function drawTasks(builder: SceneBuilder, chart: Chart, markBoxes: ReadonlyMap<string, Box>): void {
	for (const row of chart.rows) {
		if (row.kind !== "task") continue;
		const layout = row.task!;
		const { task, schedule, color, label, caption } = layout;
		const middle = row.top + row.height / 2;
		const nodeId = `gantt:task:${task.id}`;
		// A bar and its completed part move together, and a row's name and dates together, so a bar
		// dragged to new dates in Excalidraw leaves the table as it is.
		const group = { groupIds: [nodeId] };
		const cells = { groupIds: [`gantt:row:${task.id}`] };
		const markBox = markBoxes.get(task.id)!;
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

function paddedScene(builder: SceneBuilder, diagram: GanttDiagram): CanvasSpec {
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
	return {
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
	};
}

/**
 * Excalidraw sizes an arrowhead by its last run, so a dependency ends in a run
 * of its entry's approach length and heads draw alike.
 */
function withArrowheadRun(points: readonly RoutePoint[]): RoutePoint[] {
	const end = points.at(-1)!;
	const before = points.at(-2)!;
	const length = Math.abs(end.x - before.x) + Math.abs(end.y - before.y);
	const run = arrowheadRun(points);
	if (length <= run + 1) return [...points];
	const ratio = run / length;
	return [
		...points.slice(0, -1),
		{ x: end.x + (before.x - end.x) * ratio, y: end.y + (before.y - end.y) * ratio },
		end,
	];
}

/** The length of a route's final run that its arrowhead covers. */
function arrowheadRun(points: readonly RoutePoint[]): number {
	const end = points.at(-1)!;
	const before = points.at(-2)!;
	return Math.abs(end.y - before.y) < 0.01 ? ROUTE_APPROACH : ROUTE_VERTICAL_APPROACH;
}

function round(value: number): number {
	return Math.round(value * 100) / 100;
}

/** A task id with `%` and `:` escaped, so a dependency's two ids never run together. */
function escapeId(id: string): string {
	return id.replaceAll("%", "%25").replaceAll(":", "%3A");
}

function dependencyArrows(routes: readonly DependencyRoute[]): ArrowSceneElement[] {
	return routes.map((dependency) => {
		const id = `gantt:dependency:${escapeId(dependency.from)}:${escapeId(dependency.to)}`;
		const [first, ...rest] = withArrowheadRun(dependency.points).map((point) => ({
			x: round(point.x),
			y: round(point.y),
		}));
		return {
			type: "arrow",
			id,
			edgeId: id,
			sourceNodeId: `gantt:task:${dependency.from}`,
			targetNodeId: `gantt:task:${dependency.to}`,
			points: [first!, ...rest],
			strokeColor: ARROW_COLOR,
			strokeWidth: 1,
			roughness: 0,
			endArrowhead: "triangle",
		};
	});
}
