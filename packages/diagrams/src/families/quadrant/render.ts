import { Result } from "effect";
import {
	CANVAS_SPEC_VERSION,
	SKETCHI_DIAGRAM_PALETTE,
	CHART_SERIES_COLORS,
	type CanvasLineElement as LineSceneElement,
	type CanvasShapeElement as NodeSceneElement,
	type CanvasElement as SceneElement,
	type CanvasPoint as ScenePoint,
	type CanvasTextElement as TextSceneElement,
	type CanvasSpec,
} from "@sketchi/drawing";
import { type Measured } from "../measure-text";
import {
	quadrantGroupKey,
	quadrantGroups,
	QuadrantValidationError,
	type QuadrantDiagram,
	type QuadrantKey,
} from "./document";
import {
	boxAt,
	dotBox,
	overlaps,
	quadrantBoxes,
	quadrantPointPosition,
	type QuadrantBox,
} from "./layout/label-search";
import { type QuadrantPlan } from "./layout/place-labels";
import { planQuadrantLayout } from "./layout/quadrant-layout";
import {
	END_FONT,
	END_LABEL_GAP,
	END_LABEL_WIDTH,
	NAME_FONT,
	wrapped,
} from "./layout/text-metrics";

const QUADRANT_MARK_ROLE = "quadrant-mark";

/** A quadrant mark keeps its role only while it still reads as one: an unlabeled shape on its chart id. */
export function isStructurallyValidQuadrantMark(element: {
	readonly id: string;
	readonly nodeId: string;
	readonly icon?: unknown;
}): boolean {
	return (
		element.nodeId.startsWith("quadrant:") &&
		element.id === `node:${element.nodeId}` &&
		element.icon === undefined
	);
}

const PADDING = 40;
const TITLE_FONT = 20;
const LEGEND_FONT = 14;
const AXIS_TITLE_FONT = 14;

const INK = SKETCHI_DIAGRAM_PALETTE.ink;
const MUTED_INK = SKETCHI_DIAGRAM_PALETTE.muted;
const MIDLINE_COLOR = "#a99f8c";
const LEADER_COLOR = "#8c826f";
/** Dots without a group, beside grouped ones. */
const UNGROUPED_COLOR = "#8c826f";

const AXIS_LABEL_WIDTH = 130;
/** The axes run this far outside the plot. */
const AXIS_OFFSET = 14;
const AXIS_TEXT_GAP = 8;

/**
 * Washes of four categorical hues over the card surface: they tell the
 * quadrants apart without competing with the dots. Order: topLeft, topRight,
 * bottomLeft, bottomRight.
 */
const QUADRANT_HUES: Readonly<Record<QuadrantKey, string>> = {
	topLeft: CHART_SERIES_COLORS[0],
	topRight: CHART_SERIES_COLORS[2],
	bottomLeft: CHART_SERIES_COLORS[3],
	bottomRight: CHART_SERIES_COLORS[4],
};
const WASH = 0.11;

type Layer = "back" | "middle" | "front";

function round(value: number): number {
	return Math.round(value * 100) / 100;
}

/** A hue mixed into the card surface. */
function wash(hex: string, surface: string, amount: number): string {
	const channel = (color: string, offset: number) =>
		Number.parseInt(color.slice(offset, offset + 2), 16);
	return `#${[1, 3, 5]
		.map((offset) =>
			Math.round(channel(surface, offset) * (1 - amount) + channel(hex, offset) * amount)
				.toString(16)
				.padStart(2, "0"),
		)
		.join("")}`;
}

class SceneBuilder {
	readonly elements: SceneElement[] = [];
	private readonly layers: Record<Layer, string[]> = { back: [], middle: [], front: [] };
	readonly textBoxes: QuadrantBox[] = [];

	constructor(readonly surface: string) {}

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
		box: QuadrantBox,
		fontSize: number,
		color: string,
		align: "center" | "left" | "right",
		groupId?: string,
	): void {
		this.push(
			{
				type: "text",
				id,
				x: round((box.left + box.right) / 2),
				y: round((box.top + box.bottom) / 2),
				text: value.text,
				fontSize,
				maxWidth: value.width,
				textAlign: align,
				textColor: color,
				...(groupId ? { groupIds: [groupId] } : {}),
			} satisfies TextSceneElement,
			"front",
		);
		this.textBoxes.push(box);
	}

	line(
		id: string,
		from: ScenePoint,
		to: ScenePoint,
		style: Partial<LineSceneElement>,
		layer: Layer = "middle",
	): void {
		this.push(
			{
				type: "line",
				id,
				points: [
					{ x: round(from.x), y: round(from.y) },
					{ x: round(to.x), y: round(to.y) },
				],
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
		box: QuadrantBox,
		label: string,
		style: Partial<NodeSceneElement>,
		layer: Layer,
	): void {
		this.push(
			{
				type: "node",
				id: `node:${nodeId}`,
				nodeId,
				rendererRole: QUADRANT_MARK_ROLE,
				shape,
				x: round(box.left),
				y: round(box.top),
				width: round(box.right - box.left),
				height: round(box.bottom - box.top),
				label,
				roughness: 0,
				fillStyle: "solid",
				strokeWidth: 1,
				...style,
			} satisfies NodeSceneElement,
			layer,
		);
	}

	bounds(): QuadrantBox {
		let left = Infinity;
		let top = Infinity;
		let right = -Infinity;
		let bottom = -Infinity;
		const include = (box: QuadrantBox) => {
			left = Math.min(left, box.left);
			top = Math.min(top, box.top);
			right = Math.max(right, box.right);
			bottom = Math.max(bottom, box.bottom);
		};
		for (const element of this.elements) {
			if (element.type === "line" || element.type === "arrow")
				for (const point of element.points)
					include({ left: point.x, top: point.y, right: point.x, bottom: point.y });
			else if (element.type === "node")
				include({
					left: element.x,
					top: element.y,
					right: element.x + element.width,
					bottom: element.y + element.height,
				});
		}
		for (const box of this.textBoxes) include(box);
		return { left, top, right, bottom };
	}
}

/** The x axis under the plot and the y axis beside it, each an arrow toward its high end. */
function drawAxes(builder: SceneBuilder, diagram: QuadrantDiagram, size: number): void {
	const axisStyle = {
		strokeColor: MUTED_INK,
		strokeWidth: 2 as const,
		endArrowhead: "arrow" as const,
	};
	const xGroup = "quadrant:axis:x";
	const yGroup = "quadrant:axis:y";
	builder.line(
		xGroup,
		{ x: 0, y: size + AXIS_OFFSET },
		{ x: size, y: size + AXIS_OFFSET },
		{ ...axisStyle, groupIds: [xGroup] },
	);
	builder.line(
		yGroup,
		{ x: -AXIS_OFFSET, y: size },
		{ x: -AXIS_OFFSET, y: 0 },
		{ ...axisStyle, groupIds: [yGroup] },
	);
	// Under the x axis: the low end at the left, the high end at the right (the plot is wide
	// enough for both), and the title between them or on a row of its own.
	const row = size + AXIS_OFFSET + AXIS_TEXT_GAP;
	const low = wrapped(diagram.xAxis.low, END_LABEL_WIDTH, END_FONT);
	const high = wrapped(diagram.xAxis.high, END_LABEL_WIDTH, END_FONT);
	const title = wrapped(diagram.xAxis.title, size, AXIS_TITLE_FONT);
	const lowBox = boxAt(0, row, low);
	const highBox = boxAt(size - high.width, row, high);
	let titleBox = boxAt(size / 2 - title.width / 2, row, title);
	if (overlaps(titleBox, lowBox, END_LABEL_GAP) || overlaps(titleBox, highBox, END_LABEL_GAP))
		titleBox = boxAt(
			size / 2 - title.width / 2,
			Math.max(lowBox.bottom, highBox.bottom) + 4,
			title,
		);
	builder.text(`${xGroup}:low`, low, lowBox, END_FONT, MUTED_INK, "left", xGroup);
	builder.text(`${xGroup}:high`, high, highBox, END_FONT, MUTED_INK, "right", xGroup);
	builder.text(`${xGroup}:title`, title, titleBox, AXIS_TITLE_FONT, INK, "center", xGroup);
	// Left of the y axis: the high end at the top, the low end at the bottom, the title between.
	const edge = -AXIS_OFFSET - AXIS_TEXT_GAP;
	const yHigh = wrapped(diagram.yAxis.high, AXIS_LABEL_WIDTH, END_FONT);
	const yLow = wrapped(diagram.yAxis.low, AXIS_LABEL_WIDTH, END_FONT);
	const yTitle = wrapped(diagram.yAxis.title, AXIS_LABEL_WIDTH, AXIS_TITLE_FONT);
	const yHighBox = boxAt(edge - yHigh.width, 0, yHigh);
	const yLowBox = boxAt(edge - yLow.width, size - yLow.height, yLow);
	const titleTop = Math.min(
		Math.max(size / 2 - yTitle.height / 2, yHighBox.bottom + 12),
		yLowBox.top - 12 - yTitle.height,
	);
	builder.text(`${yGroup}:high`, yHigh, yHighBox, END_FONT, MUTED_INK, "right", yGroup);
	builder.text(`${yGroup}:low`, yLow, yLowBox, END_FONT, MUTED_INK, "right", yGroup);
	builder.text(
		`${yGroup}:title`,
		yTitle,
		boxAt(edge - yTitle.width, titleTop, yTitle),
		AXIS_TITLE_FONT,
		INK,
		"right",
		yGroup,
	);
}

/** Title, then a legend row of groups, left-aligned above everything else. */
function drawHeader(
	builder: SceneBuilder,
	diagram: QuadrantDiagram,
	groups: readonly string[],
	colors: ReadonlyMap<string, string>,
): void {
	const content = builder.bounds();
	const width = Math.max(content.right - content.left, 360);
	let bottom = content.top - 18;
	if (groups.length) {
		const items = groups.map((group, index) => {
			const text = wrapped(group, 200, LEGEND_FONT);
			return { index, group, text, width: 12 + 6 + text.width };
		});
		const rows: (typeof items)[] = [[]];
		let rowWidth = 0;
		for (const item of items) {
			const row = rows.at(-1)!;
			if (row.length && rowWidth + 18 + item.width > width) {
				rows.push([item]);
				rowWidth = item.width;
			} else {
				rowWidth += (row.length ? 18 : 0) + item.width;
				row.push(item);
			}
		}
		const heights = rows.map((row) => Math.max(...row.map((item) => item.text.height)));
		let top = bottom - heights.reduce((sum, height) => sum + height, 0) - (rows.length - 1) * 6;
		bottom = top - 12;
		rows.forEach((row, rowIndex) => {
			const height = heights[rowIndex]!;
			const middle = top + height / 2;
			let left = content.left;
			for (const item of row) {
				const group = `quadrant:legend:${item.index}`;
				const color = colors.get(item.group)!;
				builder.mark(
					`quadrant:key:${item.index}`,
					"ellipse",
					{ left, top: middle - 6, right: left + 12, bottom: middle + 6 },
					item.group,
					{ fillColor: color, strokeColor: builder.surface, strokeWidth: 2, groupIds: [group] },
					"front",
				);
				builder.text(
					`${group}:label`,
					item.text,
					boxAt(left + 18, middle - item.text.height / 2, item.text),
					LEGEND_FONT,
					INK,
					"left",
					group,
				);
				left += item.width + 18;
			}
			top += height + 6;
		});
	}
	const title = wrapped(diagram.title, width, TITLE_FONT);
	builder.text(
		"quadrant:title",
		title,
		boxAt(content.left, bottom - title.height, title),
		TITLE_FONT,
		INK,
		"left",
	);
}

/**
 * Lay out a quadrant chart deterministically: four tinted quadrants on a
 * square plot with their names in their corners, axis arrows carrying their
 * end labels, and every point's dot at its exact position with its label
 * beside it, or on a leader line where the plot is crowded.
 */
export function renderQuadrantDiagram(
	diagram: QuadrantDiagram,
): Result.Result<CanvasSpec, QuadrantValidationError> {
	return Result.gen(function* () {
		const builder = new SceneBuilder(diagram.style.backgroundColor);
		const plan = yield* planQuadrantLayout(diagram);
		drawPlot(builder, diagram, plan);
		drawAxes(builder, diagram, plan.size);
		const groups = quadrantGroups(diagram);
		const colors = new Map(groups.map((group, index) => [group, CHART_SERIES_COLORS[index]!]));
		drawPoints(builder, diagram, plan, groups, colors);
		drawHeader(builder, diagram, groups, colors);
		return paddedCanvas(builder, diagram);
	});
}

function drawPlot(builder: SceneBuilder, diagram: QuadrantDiagram, plan: QuadrantPlan): void {
	const { size } = plan;
	const quadrants = quadrantBoxes(size);
	for (const key of Object.keys(quadrants) as QuadrantKey[]) {
		const tint = wash(QUADRANT_HUES[key], builder.surface, WASH);
		const group = `quadrant:region:${key}`;
		builder.mark(
			group,
			"rectangle",
			quadrants[key],
			diagram.quadrants[key],
			{ fillColor: tint, strokeColor: tint, groupIds: [group] },
			"back",
		);
		const name = plan.names[key];
		builder.text(
			`quadrant:name:${key}`,
			name.text,
			name.box,
			NAME_FONT,
			MUTED_INK,
			key === "topRight" || key === "bottomRight" ? "right" : "left",
			group,
		);
	}
	const midline = { strokeColor: MIDLINE_COLOR };
	builder.line(
		"quadrant:midline:vertical",
		{ x: size / 2, y: 0 },
		{ x: size / 2, y: size },
		midline,
	);
	builder.line(
		"quadrant:midline:horizontal",
		{ x: 0, y: size / 2 },
		{ x: size, y: size / 2 },
		midline,
	);
}

function pointColor(
	name: string | undefined,
	groups: readonly string[],
	colors: ReadonlyMap<string, string>,
): string {
	const pointGroup =
		name === undefined
			? undefined
			: groups.find((group) => quadrantGroupKey(group) === quadrantGroupKey(name));
	return pointGroup !== undefined
		? colors.get(pointGroup)!
		: groups.length
			? UNGROUPED_COLOR
			: CHART_SERIES_COLORS[0];
}

function drawPoints(
	builder: SceneBuilder,
	diagram: QuadrantDiagram,
	plan: QuadrantPlan,
	groups: readonly string[],
	colors: ReadonlyMap<string, string>,
): void {
	const plot = { left: 0, top: 0, right: plan.size, bottom: plan.size };
	diagram.points.forEach((point, index) => {
		const group = `quadrant:point:${index}`;
		const center = quadrantPointPosition(point, plot);
		builder.mark(
			group,
			"ellipse",
			dotBox(center),
			point.label,
			{
				fillColor: pointColor(point.group, groups, colors),
				strokeColor: builder.surface,
				strokeWidth: 2,
				groupIds: [group],
			},
			"front",
		);
		const label = plan.labels[index]!;
		if (label.leader)
			builder.line(`quadrant:leader:${index}`, label.leader[0], label.leader[1], {
				strokeColor: LEADER_COLOR,
				groupIds: [group],
			});
		builder.text(
			`quadrant:label:${index}`,
			label.text,
			label.box,
			plan.labelFont,
			INK,
			label.box.left >= center.x ? "left" : label.box.right <= center.x ? "right" : "center",
			group,
		);
	});
}

function paddedCanvas(builder: SceneBuilder, diagram: QuadrantDiagram): CanvasSpec {
	const box = builder.bounds();
	const dx = PADDING - box.left;
	const dy = PADDING - box.top;
	const elements = builder.elements.map((element): SceneElement => {
		if (element.type === "line") {
			const [first, second, ...rest] = element.points.map((point) => ({
				x: round(point.x + dx),
				y: round(point.y + dy),
			}));
			return { ...element, points: [first!, second!, ...rest] };
		}
		if (element.type === "arrow") return element;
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
