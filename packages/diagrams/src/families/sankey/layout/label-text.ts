import { estimateTextWidth, wrapTextToWidth } from "@sketchi/drawing";
import { type SankeyDiagram } from "../document";
import { formatValue, unitParts } from "../../chart/layout/value-scale";
import { type SankeyBox } from "./geometry";
import { SANKEY_LINE_HEIGHT } from "./sankey-metrics";

export function measure(text: string, fontSize: number, maxWidth: number) {
	const wrapped = wrapTextToWidth(text, maxWidth, fontSize);
	const lines = wrapped.split("\n");
	return {
		text: wrapped,
		width: Math.ceil(Math.max(...lines.map((line) => estimateTextWidth(line, fontSize)))),
		height: Math.ceil(lines.length * fontSize * SANKEY_LINE_HEIGHT),
	};
}

export type Measured = ReturnType<typeof measure>;

export interface SankeyText {
	readonly text: string;
	readonly fontSize: number;
	readonly width: number;
	readonly height: number;
	readonly align: "left" | "right" | "center";
	readonly box: SankeyBox;
}

/** A node's label as drawn, before wrapping: its name over its total, in the diagram's unit. */
export function sankeyNodeText(
	diagram: Pick<SankeyDiagram, "unit">,
	label: string,
	total: number,
): string {
	return `${label}\n${formatValue(total, unitParts(diagram.unit))}`;
}

/**
 * A flow's text as drawn, before wrapping: its value under its label when it
 * has one. A word unit ("visits") reads once on each total, so flow values
 * stay bare beside them; symbols and scale letters stay ($310k, 12%). A label
 * that only restates the value ("300", "$310k") draws once, as the value.
 */
export function sankeyFlowText(
	diagram: Pick<SankeyDiagram, "unit">,
	link: Pick<SankeyDiagram["links"][number], "label" | "value">,
): string {
	const parts = unitParts(diagram.unit);
	const value = formatValue(
		link.value,
		parts.suffix.startsWith(" ") ? { ...parts, suffix: "" } : parts,
	);
	if (link.label === undefined) return value;
	const bare = (text: string) => text.replace(/[\s,]+/gu, "").toLowerCase();
	const restated = [value, formatValue(link.value, parts), String(link.value)].map(bare);
	return restated.includes(bare(link.label)) ? value : `${link.label}\n${value}`;
}
