import { CANVAS_SPEC_VERSION, type CanvasSpec } from "@sketchi/drawing";
import { type ChartDiagram } from "../document";
import { layoutChart } from "../layout/chart-layout";
import { chartColors } from "./chart-palette";
import { type Layer, paintMark } from "./paint-marks";

/** A chart mark keeps its role only while it still reads as one: an unlabeled shape on its chart id. */
export function isStructurallyValidChartMark(element: {
	readonly id: string;
	readonly nodeId: string;
	readonly icon?: unknown;
}): boolean {
	return (
		element.nodeId.startsWith("chart:") &&
		element.id === `node:${element.nodeId}` &&
		element.icon === undefined
	);
}

export function renderChartDiagram(diagram: ChartDiagram): CanvasSpec {
	const layout = layoutChart(diagram);
	const paint = { colors: chartColors(diagram), surface: diagram.style.backgroundColor };
	const painted = layout.marks.map((mark) => paintMark(mark, paint));
	const layer = (name: Layer) =>
		painted.filter((entry) => entry.layer === name).map((entry) => entry.element.id);
	return {
		kind: "canvas",
		version: CANVAS_SPEC_VERSION,
		diagramId: diagram.id,
		title: diagram.title,
		width: layout.width,
		height: layout.height,
		accentColor: diagram.style.accentColor,
		backgroundColor: diagram.style.backgroundColor,
		elements: painted.map((entry) => entry.element),
		layers: [],
		layouts: [],
		zOrder: [...layer("back"), ...layer("middle"), ...layer("front")],
	};
}
