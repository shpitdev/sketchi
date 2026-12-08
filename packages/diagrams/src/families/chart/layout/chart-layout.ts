import { type ChartDiagram } from "../document";
import { ruleStretchesClearOfText } from "../../lines-under-text";
import { barPlan, chartBarOrientation } from "./bar-geometry";
import { placeColumns } from "./column-plan";
import { placeHeader } from "./header-plan";
import { placeHorizontalBars } from "./horizontal-bar-plan";
import { placeLines } from "./line-plan";
import { placePie } from "./pie-plan";
import { type Box, type ChartMark, isRule, marksBounds, MarkSheet, round } from "./placed-marks";

const PADDING = 40;

export interface ChartLayout {
	readonly width: number;
	readonly height: number;
	readonly marks: readonly ChartMark[];
}

function placeChart(sheet: MarkSheet, diagram: ChartDiagram): void {
	if (diagram.kind === "pie") {
		placePie(sheet, diagram);
		placeHeader(sheet, diagram, undefined);
	} else if (diagram.kind === "line") {
		placeLines(sheet, diagram);
		placeHeader(sheet, diagram, "line");
	} else {
		const plan = barPlan(diagram);
		if (chartBarOrientation(diagram) === "horizontal") placeHorizontalBars(sheet, plan);
		else placeColumns(sheet, plan);
		placeHeader(sheet, diagram, "bar");
	}
}

/** Gridlines, baselines and axes break wherever they would run behind text. */
function rulesClearOfText(marks: readonly ChartMark[], textBoxes: readonly Box[]): ChartMark[] {
	return marks.flatMap((mark): ChartMark[] => {
		if (!isRule(mark)) return [mark];
		const stretches = ruleStretchesClearOfText(mark.from, mark.to, textBoxes);
		if (!stretches) return [mark];
		return stretches.map(([from, to], index) => ({
			...mark,
			id: index === 0 ? mark.id : `${mark.id}:${index}`,
			from,
			to,
		}));
	});
}

function shiftMark(mark: ChartMark, dx: number, dy: number): ChartMark {
	const shift = (point: { readonly x: number; readonly y: number }) => ({
		x: round(point.x + dx),
		y: round(point.y + dy),
	});
	if (mark.kind === "line") return { ...mark, from: shift(mark.from), to: shift(mark.to) };
	if (mark.kind === "text") return { ...mark, center: shift(mark.center) };
	return {
		...mark,
		box: { ...mark.box, x: round(mark.box.x + dx), y: round(mark.box.y + dy) },
	};
}

/** Lay out a chart deterministically: axes, marks, labels and legend. */
export function layoutChart(diagram: ChartDiagram): ChartLayout {
	const sheet = new MarkSheet();
	placeChart(sheet, diagram);
	const marks = rulesClearOfText(sheet.marks, sheet.textBoxes);
	const box = marksBounds(marks);
	const dx = PADDING - box.left;
	const dy = PADDING - box.top;
	return {
		width: Math.ceil(box.right - box.left + PADDING * 2),
		height: Math.ceil(box.bottom - box.top + PADDING * 2),
		marks: marks.map((mark) => shiftMark(mark, dx, dy)),
	};
}
