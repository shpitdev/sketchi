import type { GanttDiagram } from "./document";
import {
	CANVAS_SPEC_VERSION,
	SKETCHI_DIAGRAM_PALETTE,
	type CanvasConnectorElement as ArrowSceneElement,
	type CanvasLineElement as LineSceneElement,
	type CanvasShapeElement as NodeSceneElement,
	type CanvasElement as SceneElement,
	type CanvasTextElement as TextSceneElement,
	type CanvasSpec,
} from "@sketchi/drawing";
import { layoutGanttDiagram, type GanttLayout } from "./layout/layout-search";
import type {
	PlacedArrow,
	PlacedItem,
	PlacedLine,
	PlacedMark,
	PlacedText,
} from "./layout/placed-items";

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

const INK = SKETCHI_DIAGRAM_PALETTE.ink;
const MUTED_INK = SKETCHI_DIAGRAM_PALETTE.muted;
const GRID_COLOR = "#e6dfd2";
const ROW_RULE_COLOR = "#ebe4d8";
const BAND_GRID_COLOR = "#cbbfa9";
const AXIS_COLOR = "#8c826f";
const TODAY_COLOR = "#c0392b";
/** The completed part of a bar mixes this much ink into its color. */
const PROGRESS_SHADE = 0.35;
const ARROW_COLOR = "#5c5345";

const TEXT_COLORS: Record<PlacedText["role"], string> = {
	phase: INK,
	"phase-caption": MUTED_INK,
	"task-label": INK,
	"task-caption": MUTED_INK,
	tick: MUTED_INK,
	band: INK,
	today: TODAY_COLOR,
	title: INK,
};

const LINE_COLORS: Record<PlacedLine["role"], string> = {
	"row-rule": ROW_RULE_COLOR,
	grid: GRID_COLOR,
	"band-grid": BAND_GRID_COLOR,
	"band-edge": BAND_GRID_COLOR,
	axis: AXIS_COLOR,
	today: TODAY_COLOR,
};

type Layer = "back" | "middle" | "front";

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

export function drawGanttScene({ diagram, placed }: GanttLayout): CanvasSpec {
	const elements = placed.items.map(itemElement);
	const layerOf = (index: number): Layer => itemLayer(placed.items[index]!);
	const idsIn = (layer: Layer) =>
		elements.filter((_, index) => layerOf(index) === layer).map((element) => element.id);
	return {
		kind: "canvas",
		version: CANVAS_SPEC_VERSION,
		diagramId: diagram.id,
		title: diagram.title,
		width: placed.width,
		height: placed.height,
		accentColor: diagram.style.accentColor,
		backgroundColor: diagram.style.backgroundColor,
		elements,
		layers: [],
		layouts: [],
		zOrder: [...idsIn("back"), ...idsIn("middle"), ...idsIn("front")],
	};
}

function itemLayer(item: PlacedItem): Layer {
	if (item.kind === "mark") return "middle";
	if (item.kind === "line") return item.role === "today" ? "middle" : "back";
	return "front";
}

function itemElement(item: PlacedItem): SceneElement {
	if (item.kind === "text") return textElement(item);
	if (item.kind === "mark") return markElement(item);
	if (item.kind === "line") return lineElement(item);
	return arrowElement(item);
}

function textElement(text: PlacedText): TextSceneElement {
	return {
		type: "text",
		id: text.id,
		x: text.x,
		y: text.y,
		text: text.text,
		fontSize: text.fontSize,
		maxWidth: text.maxWidth,
		textAlign: text.align,
		textColor: TEXT_COLORS[text.role],
		...(text.groupIds && { groupIds: [...text.groupIds] }),
	};
}

function markElement(mark: PlacedMark): NodeSceneElement {
	// The completed part of a bar fills a darker shade of its color.
	const color =
		mark.part === "milestone" ? INK : mark.part === "progress" ? shade(mark.color) : mark.color;
	return {
		type: "node",
		id: `node:${mark.nodeId}`,
		nodeId: mark.nodeId,
		rendererRole: GANTT_MARK_ROLE,
		shape: mark.part === "milestone" ? "diamond" : "rectangle",
		x: mark.x,
		y: mark.y,
		width: mark.width,
		height: mark.height,
		label: mark.label,
		roughness: 0,
		fillStyle: "solid",
		strokeWidth: 1,
		fillColor: color,
		strokeColor: color,
		groupIds: [...mark.groupIds],
	};
}

function lineElement(line: PlacedLine): LineSceneElement {
	const [first, second, ...rest] = line.points;
	return {
		type: "line",
		id: line.id,
		points: [first!, second!, ...rest],
		roughness: 0,
		strokeWidth: 1,
		strokeColor: LINE_COLORS[line.role],
		...(line.role === "today" && { strokeStyle: "dashed" as const }),
	};
}

function arrowElement(arrow: PlacedArrow): ArrowSceneElement {
	const [first, ...rest] = arrow.points;
	return {
		type: "arrow",
		id: arrow.id,
		edgeId: arrow.id,
		sourceNodeId: `gantt:task:${arrow.from}`,
		targetNodeId: `gantt:task:${arrow.to}`,
		points: [first!, ...rest],
		strokeColor: ARROW_COLOR,
		strokeWidth: 1,
		roughness: 0,
		endArrowhead: "triangle",
	};
}
