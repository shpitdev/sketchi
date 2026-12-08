import { type TimelineDiagram } from "./document";
import {
	boundLabelWidth,
	CANVAS_SPEC_VERSION,
	type CanvasLineElement as LineSceneElement,
	type CanvasShapeElement as NodeSceneElement,
	type CanvasElement as SceneElement,
	type CanvasTextElement as TextSceneElement,
	type CanvasSpec,
} from "@sketchi/drawing";

import { MUTED_INK, timelineLayout, type TimelineLayout } from "./layout/anchors";
import type { Placement } from "./layout/lane-placement";
import { axisPlan, layoutRows, planRows, type AxisPlan, type RowLayout } from "./layout/rows";
import { breakLabel, insideSpan, space } from "./layout/spacing";
import {
	BAR_HEIGHT,
	BAR_TRACK_GAP,
	BREAK_FONT_SIZE,
	BREAK_TICK_RUN,
	CONTINUATION_LENGTH,
	DIAMOND_SIZE,
	DOT_SIZE,
	LABEL_BASE,
	LANE_FONT_SIZE,
	MIN_BAR_WIDTH,
	PART_GAP,
	TEXT_LINE_HEIGHT,
	TEXT_WIDTH,
} from "./layout/timeline-metrics";

export const TIMELINE_MARKER_ROLE = "timeline-marker";

const PADDING = 40;
const HEADER_FONT_SIZE = 14;
/**
 * A single row wider than this lengthens its stems, moving every label out
 * from the axis, until it reads this wide or its labels stand this far out.
 */
const STEM_ASPECT = 2.3;
const MAX_LABEL_BASE = 140;
const LABEL_BASE_STEP = 6;
const LANE_GAP = 28;
const ROW_GAP = 48;
const HEADER_GAP = 18;
const TODAY_LABEL_GAP = 6;
const TARGET_ASPECT = 2;
const ROW_PENALTY = 0.3;
/** A single row wider than this breaks its widest gaps, or wraps. */
const MAX_ASPECT = 3.5;
/** Hosted PNGs frame the drawing this tightly, so the cap is measured there. */
const EXPORT_PADDING = 20;

const STEM_COLOR = "#b9ad95";
const TODAY_COLOR = "#c0392b";

type Layer = "back" | "middle" | "front";

/** Elements in drawing order, and the layer each draws in. */
interface Scene {
	readonly elements: SceneElement[];
	readonly layers: Record<Layer, string[]>;
}

function add(scene: Scene, layer: Layer, element: SceneElement): void {
	scene.elements.push(element);
	scene.layers[layer].push(element.id);
}

function lineElement(
	id: string,
	points: LineSceneElement["points"],
	extra: Partial<LineSceneElement> = {},
): LineSceneElement {
	return { type: "line", id, points, ...extra };
}

function textElement(
	id: string,
	value: string,
	centerX: number,
	centerY: number,
	fontSize: number,
	color: string,
	extra: Partial<TextSceneElement> = {},
): TextSceneElement {
	return {
		type: "text",
		id,
		x: centerX,
		y: centerY,
		text: value,
		fontSize,
		maxWidth: TEXT_WIDTH,
		textColor: color,
		...extra,
	};
}

/** One lane of one row, where it draws. */
interface LaneRow {
	readonly rowLayout: RowLayout;
	readonly rowIndex: number;
	readonly laneIndex: number;
	readonly axisY: number;
	/** The row continues on the next one. */
	readonly continued: boolean;
}

/**
 * Axis segments between breaks, then break ticks around each break's
 * duration, and row continuations. A row that ends in a break draws all
 * of it before the continuation. Every lane leaves the same gap, so a
 * break's ticks line up across lanes under its one duration.
 */
function composeAxis(
	layout: TimelineLayout,
	scene: Scene,
	breaks: ReadonlySet<number>,
	{ rowLayout, rowIndex, laneIndex, axisY, continued }: LaneRow,
): void {
	const { laneNames } = layout;
	const tone = layout.tones[laneIndex]!;
	const left = layout.laneLabelWidth;
	const suffix = `${laneIndex}:${rowIndex}`;
	// Long rough strokes double up; structural lines draw clean.
	const stroke = {
		strokeColor: tone.stroke,
		strokeWidth: 2 as const,
		roughness: 0 as const,
	};
	const rowBreaks = [...breaks]
		.toSorted((a, b) => a - b)
		.filter((key) => key >= rowLayout.row.first && key <= rowLayout.row.last)
		.map((key) => ({ x: left + rowLayout.breakX(key), ...breakLabel(layout, key) }));
	const stops = [
		left + rowLayout.axisStart,
		...rowBreaks.flatMap((entry) => [entry.x - entry.half, entry.x + entry.half]),
		left + rowLayout.axisEnd,
	];
	for (let segment = 0; segment < stops.length; segment += 2)
		if (stops[segment + 1]! > stops[segment]!)
			add(
				scene,
				"back",
				lineElement(
					`axis:${suffix}${segment ? `:${segment / 2}` : ""}`,
					[
						{ x: stops[segment]!, y: axisY },
						{ x: stops[segment + 1]!, y: axisY },
					],
					stroke,
				),
			);
	rowBreaks.forEach((entry, index) => {
		for (const side of [-1, 1])
			add(
				scene,
				"front",
				lineElement(
					`break:${suffix}:${index}:${side < 0 ? "a" : "b"}`,
					[
						{ x: entry.x + side * entry.half - BREAK_TICK_RUN, y: axisY + 7 },
						{ x: entry.x + side * entry.half + BREAK_TICK_RUN, y: axisY - 7 },
					],
					stroke,
				),
			);
		// Every lane breaks at the same moment, so the first lane states its time once.
		if (laneIndex === 0)
			add(
				scene,
				"front",
				textElement(
					`break-label:${suffix}:${index}`,
					entry.text,
					entry.x,
					axisY,
					BREAK_FONT_SIZE,
					tone.ink,
				),
			);
	});
	if (rowIndex > 0)
		add(
			scene,
			"back",
			lineElement(
				`continue-in:${suffix}`,
				[
					{ x: left, y: axisY },
					{ x: left + CONTINUATION_LENGTH, y: axisY },
				],
				{ ...stroke, strokeStyle: "dashed" },
			),
		);
	if (continued)
		add(
			scene,
			"back",
			lineElement(
				`continue-out:${suffix}`,
				[
					{ x: left + rowLayout.axisEnd, y: axisY },
					{ x: left + rowLayout.axisEnd + CONTINUATION_LENGTH, y: axisY },
				],
				{ ...stroke, strokeStyle: "dashed", endArrowhead: "arrow" },
			),
		);
	if (laneNames.length)
		add(
			scene,
			"front",
			textElement(
				`lane:${suffix}`,
				laneNames[laneIndex]!,
				left - 16 - boundLabelWidth(laneNames[laneIndex]!, LANE_FONT_SIZE, 160) / 2,
				axisY,
				LANE_FONT_SIZE,
				tone.ink,
				{ maxWidth: 160, textAlign: "right" },
			),
		);
}

/** One event: its marker or bar, its stem and its label lines. */
function composeEvent(
	layout: TimelineLayout,
	scene: Scene,
	{ rowLayout, laneIndex, axisY }: LaneRow,
	placement: Placement,
): void {
	const tone = layout.tones[laneIndex]!;
	const left = layout.laneLabelWidth;
	const { item } = placement;
	const id = `event:${item.event.id}`;
	const group = { groupIds: [id] };
	const trackY = axisY + placement.track * (BAR_HEIGHT + BAR_TRACK_GAP);
	const stemX = left + placement.stemX;
	if (item.span) {
		const startX = left + rowLayout.localX(item.startKey);
		const endX = left + rowLayout.localX(item.endKey);
		add(scene, "middle", {
			type: "node",
			id: `node:${id}`,
			nodeId: id,
			rendererRole: TIMELINE_MARKER_ROLE,
			shape: "rectangle",
			x: startX,
			y: trackY - BAR_HEIGHT / 2,
			width: Math.max(MIN_BAR_WIDTH, endX - startX),
			height: BAR_HEIGHT,
			label: item.event.label,
			fillColor: tone.wash,
			strokeColor: tone.stroke,
			...group,
		} satisfies NodeSceneElement);
	} else {
		const milestone = item.event.kind === "milestone";
		const size = milestone ? DIAMOND_SIZE : DOT_SIZE;
		add(scene, "front", {
			type: "node",
			id: `node:${id}`,
			nodeId: id,
			rendererRole: TIMELINE_MARKER_ROLE,
			shape: milestone ? "diamond" : "ellipse",
			x: stemX - size / 2,
			y: axisY - size / 2,
			width: size,
			height: size,
			label: item.event.label,
			fillColor: tone.stroke,
			strokeColor: tone.stroke,
			...group,
		} satisfies NodeSceneElement);
	}
	const nearY = axisY + placement.side * placement.near;
	add(
		scene,
		"back",
		lineElement(
			`stem:${id}`,
			[
				{ x: stemX, y: axisY + placement.side * placement.stemStart },
				{ x: stemX, y: nearY },
			],
			{ strokeColor: STEM_COLOR, strokeWidth: 1, roughness: 0, ...group },
		),
	);
	const blockLeft = left + placement.left;
	let cursor = placement.side < 0 ? nearY - item.height : nearY;
	// Each line centers over the stem as far as its block allows, which
	// keeps the date over its own marker in a dense cluster.
	for (const part of item.parts) {
		const partWidth = boundLabelWidth(part.text, part.fontSize, TEXT_WIDTH);
		const centerX = Math.min(
			Math.max(stemX, blockLeft + partWidth / 2),
			blockLeft + item.width - partWidth / 2,
		);
		const align = centerX === stemX ? "center" : centerX < stemX ? "right" : "left";
		add(
			scene,
			"front",
			textElement(
				part.id,
				part.text,
				centerX,
				cursor + part.height / 2,
				part.fontSize,
				part.color,
				{
					textAlign: align,
					...group,
				},
			),
		);
		cursor += part.height + PART_GAP;
	}
}

interface Composed {
	readonly elements: readonly SceneElement[];
	readonly zOrder: string[];
	readonly height: number;
}

function compose(
	layout: TimelineLayout,
	breaks: ReadonlySet<number>,
	rowLayouts: readonly RowLayout[],
): Composed {
	const { header, todayCaption } = layout;
	const scene: Scene = { elements: [], layers: { back: [], middle: [], front: [] } };
	const headerHeight = header ? Math.ceil(HEADER_FONT_SIZE * TEXT_LINE_HEIGHT) : 0;
	const todayHeight = todayCaption ? Math.ceil(13 * TEXT_LINE_HEIGHT) : 0;
	let y = header ? headerHeight + HEADER_GAP : 0;
	const left = layout.laneLabelWidth;
	rowLayouts.forEach((rowLayout, rowIndex) => {
		const rowTop = y;
		const hasToday = rowLayout.todayX !== undefined;
		if (hasToday) y += todayHeight + TODAY_LABEL_GAP;
		const continued = rowIndex < rowLayouts.length - 1;
		rowLayout.lanes.forEach((lane, laneIndex) => {
			const at: LaneRow = { rowLayout, rowIndex, laneIndex, axisY: y + lane.above, continued };
			composeAxis(layout, scene, breaks, at);
			for (const placement of lane.placements) composeEvent(layout, scene, at, placement);
			y = at.axisY + lane.below + (laneIndex < rowLayout.lanes.length - 1 ? LANE_GAP : 0);
		});
		if (hasToday) {
			const todayX = left + rowLayout.todayX;
			add(
				scene,
				"back",
				lineElement(
					`today:${rowIndex}`,
					[
						{ x: todayX, y: rowTop + todayHeight + TODAY_LABEL_GAP / 2 },
						{ x: todayX, y },
					],
					{ strokeColor: TODAY_COLOR, strokeWidth: 1, strokeStyle: "dashed", roughness: 0 },
				),
			);
			add(
				scene,
				"front",
				textElement(
					`today-label:${rowIndex}`,
					todayCaption!,
					todayX,
					rowTop + todayHeight / 2,
					13,
					TODAY_COLOR,
				),
			);
		}
		y += ROW_GAP;
	});
	y -= ROW_GAP;
	if (header)
		add(
			scene,
			"front",
			textElement(
				"header",
				header,
				boundLabelWidth(header, HEADER_FONT_SIZE, 400) / 2,
				headerHeight / 2,
				HEADER_FONT_SIZE,
				MUTED_INK,
				{ maxWidth: 400, textAlign: "left" },
			),
		);
	const { back, middle, front } = scene.layers;
	return { elements: scene.elements, zOrder: [...back, ...middle, ...front], height: y };
}

interface Bounds {
	readonly minX: number;
	readonly maxX: number;
	readonly minY: number;
	readonly maxY: number;
}

function bounds(elements: readonly SceneElement[]): Bounds {
	let minX = Infinity;
	let maxX = -Infinity;
	let minY = Infinity;
	let maxY = -Infinity;
	const include = (x0: number, y0: number, x1: number, y1: number) => {
		minX = Math.min(minX, x0);
		maxX = Math.max(maxX, x1);
		minY = Math.min(minY, y0);
		maxY = Math.max(maxY, y1);
	};
	for (const element of elements) {
		if (element.type === "line" || element.type === "arrow")
			for (const point of element.points) include(point.x, point.y, point.x, point.y);
		else if (element.type === "text") {
			const width = boundLabelWidth(element.text, element.fontSize, element.maxWidth ?? TEXT_WIDTH);
			const height = element.text.split("\n").length * element.fontSize * TEXT_LINE_HEIGHT;
			include(
				element.x - width / 2,
				element.y - height / 2,
				element.x + width / 2,
				element.y + height / 2,
			);
		} else if (element.type === "node" || element.type === "frame")
			include(element.x, element.y, element.x + element.width, element.y + element.height);
	}
	return { minX, maxX, minY, maxY };
}

interface Arrangement {
	readonly count: number;
	readonly composed: Composed;
	readonly box: Bounds;
	readonly score: number;
	/** Lane sides holding a label, each of which a longer stem moves out. */
	readonly labeled: number;
}

/** The plan drawn in `count` rows, unless it has fewer cuts than that needs. */
function arrange(
	layout: TimelineLayout,
	plan: AxisPlan,
	count: number,
	labelBase = LABEL_BASE,
): Arrangement | undefined {
	const rows = planRows(layout, plan, count);
	if (rows.length < count) return undefined;
	const rowLayouts = layoutRows(layout, plan, rows, labelBase);
	const composed = compose(layout, plan.breaks, rowLayouts);
	const box = bounds(composed.elements);
	const aspect = (box.maxX - box.minX + PADDING * 2) / (box.maxY - box.minY + PADDING * 2);
	const score = Math.abs(Math.log(aspect / TARGET_ASPECT)) + ROW_PENALTY * (count - 1);
	const labeled = rowLayouts
		.flatMap(({ lanes }) => lanes)
		.reduce(
			(sum, { placements }) =>
				sum +
				(placements.some(({ side }) => side < 0) ? 1 : 0) +
				(placements.some(({ side }) => side > 0) ? 1 : 0),
			0,
		);
	return { count, composed, box, score, labeled };
}

function closest(options: readonly Arrangement[]): Arrangement | undefined {
	return options.reduce<Arrangement | undefined>(
		(best, option) => (!best || option.score < best.score - 1e-9 ? option : best),
		undefined,
	);
}

function exportAspect({ box }: Arrangement): number {
	return (box.maxX - box.minX + EXPORT_PADDING * 2) / (box.maxY - box.minY + EXPORT_PADDING * 2);
}

/** The widest gap on the axis that a break would shorten by at least its own length. */
function compressible(layout: TimelineLayout, { x, breaks, reachBefore }: AxisPlan) {
	return layout.gaps
		.map((gap, key) => ({ gap, key, free: x[key + 1]! - reachBefore[key]! }))
		.filter(
			({ gap, key, free }) =>
				gap > 0 && !breaks.has(key) && !insideSpan(layout, key) && free >= 2 * layout.breakLength,
		)
		.toSorted((a, b) => b.free - a.free || a.key - b.key)[0];
}

/**
 * Wrap into the row count whose aspect is closest to the target. A single row
 * past the cap breaks its widest gaps first, one at a time, so each continuous
 * stretch stays to scale. If that can't fit, it wraps.
 */
function chooseArrangement(layout: TimelineLayout): Arrangement {
	const maxRows = Math.max(1, Math.min(12, Math.ceil(layout.items.length / 2)));
	const natural = axisPlan(layout, space(layout, new Set()));
	const arrangements: Arrangement[] = [];
	for (let count = 1; count <= maxRows; count += 1) {
		const arrangement = arrange(layout, natural, count);
		if (!arrangement) break;
		arrangements.push(arrangement);
	}
	let best = closest(arrangements)!;
	let plan = natural;
	if (layout.dated && best.count === 1 && exportAspect(best) > MAX_ASPECT) {
		const forced = new Set<number>();
		let single = best;
		for (
			let widest = compressible(layout, plan);
			widest && exportAspect(single) > MAX_ASPECT;
			widest = compressible(layout, plan)
		) {
			forced.add(widest.key);
			plan = axisPlan(layout, space(layout, forced));
			single = arrange(layout, plan, 1)!;
		}
		// With no wrap to fall back on, the broken row is still the narrowest.
		best = exportAspect(single) <= MAX_ASPECT ? single : (closest(arrangements.slice(1)) ?? single);
		if (best !== single) plan = natural;
	}
	return best.count === 1 && exportAspect(best) > STEM_ASPECT
		? lengthenStems(layout, plan, best)
		: best;
}

/**
 * A single row still too wide stands its labels farther out on longer stems:
 * the fewest LABEL_BASE_STEP steps, up to MAX_LABEL_BASE, that bring it within
 * STEM_ASPECT, or all of them. Each step moves every label out by the step,
 * so the row grows by the step on each labeled lane side: that predicts the
 * count, and its neighbor confirms it, without laying out every step.
 */
function lengthenStems(layout: TimelineLayout, plan: AxisPlan, best: Arrangement): Arrangement {
	const steps = Math.floor((MAX_LABEL_BASE - LABEL_BASE) / LABEL_BASE_STEP);
	const stepped = new Map<number, Arrangement>([[0, best]]);
	const at = (step: number) => {
		const known = stepped.get(step);
		if (known) return known;
		const arrangement = arrange(layout, plan, 1, LABEL_BASE + step * LABEL_BASE_STEP)!;
		stepped.set(step, arrangement);
		return arrangement;
	};
	const fits = (step: number) => exportAspect(at(step)) <= STEM_ASPECT;
	const height = ({ box }: Arrangement) => box.maxY - box.minY;
	const width = best.box.maxX - best.box.minX;
	const growth = LABEL_BASE_STEP * best.labeled;
	const needed = (width + 2 * EXPORT_PADDING) / STEM_ASPECT - 2 * EXPORT_PADDING - height(best);
	let step = growth > 0 ? Math.min(steps, Math.max(1, Math.ceil(needed / growth))) : steps;
	if (fits(step)) while (step > 1 && fits(step - 1)) step -= 1;
	else while (step < steps && !fits(step)) step += 1;
	return at(step);
}

/** Rendered timelines: a time-scaled axis per lane with labels on both sides. */
export function renderTimelineDiagram(input: TimelineDiagram): CanvasSpec {
	const { composed, box } = chooseArrangement(timelineLayout(input));
	const dx = PADDING - box.minX;
	const dy = PADDING - box.minY;
	const elements = composed.elements.map((element): SceneElement => {
		if (element.type === "line" || element.type === "arrow") {
			const [first, ...rest] = element.points.map((point) => ({
				x: point.x + dx,
				y: point.y + dy,
			}));
			return element.type === "line"
				? { ...element, points: [first!, rest[0]!, ...rest.slice(1)] }
				: { ...element, points: [first!, ...rest] };
		}
		return { ...element, x: element.x + dx, y: element.y + dy };
	});
	return {
		kind: "canvas",
		version: CANVAS_SPEC_VERSION,
		diagramId: input.id,
		title: input.title,
		width: Math.ceil(box.maxX - box.minX + PADDING * 2),
		height: Math.ceil(box.maxY - box.minY + PADDING * 2),
		accentColor: input.style.accentColor,
		backgroundColor: input.style.backgroundColor,
		elements,
		layers: [],
		layouts: [],
		zOrder: composed.zOrder,
	};
}

/** A marker keeps its role only while it still reads as one: a thin shape on its event id. */
export function isStructurallyValidTimelineMarker(element: {
	readonly id: string;
	readonly nodeId: string;
	readonly height: number;
	readonly icon?: unknown;
}): boolean {
	return (
		element.nodeId.startsWith("event:") &&
		element.id === `node:${element.nodeId}` &&
		element.height <= DIAMOND_SIZE &&
		element.icon === undefined
	);
}
