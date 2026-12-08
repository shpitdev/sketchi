import { Result } from "effect";
import { parseChartDiagram } from "./document";

export const chartFixture = parseChartDiagram({
	id: "quarterly-revenue-chart",
	title: "Quarterly revenue",
	type: "chart",
	kind: "bar",
	categories: ["Q1", "Q2", "Q3", "Q4"],
	series: [
		{ name: "2025", values: [42, 51, 47, 63] },
		{ name: "2026", values: [48, 57, 61, 72] },
	],
	unit: "$M",
	categoryAxisTitle: "Quarter",
	valueAxisTitle: "Revenue",
}).pipe(Result.getOrThrow);
