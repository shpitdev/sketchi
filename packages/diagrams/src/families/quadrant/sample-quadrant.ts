import { Result } from "effect";
import { parseQuadrantDiagram, quadrantDiagramType } from "./document";

export const quadrantFixture = parseQuadrantDiagram({
	id: "effort-impact-backlog",
	title: "Effort vs impact",
	type: quadrantDiagramType,
	xAxis: { title: "Effort", low: "Low effort", high: "High effort" },
	yAxis: { title: "Impact", low: "Low impact", high: "High impact" },
	quadrants: {
		topLeft: "Quick wins",
		topRight: "Major projects",
		bottomLeft: "Fill-ins",
		bottomRight: "Thankless tasks",
	},
	points: [
		{ label: "Dark mode", x: 0.2, y: 0.7 },
		{ label: "SSO login", x: 0.75, y: 0.85 },
		{ label: "CSV export", x: 0.3, y: 0.35 },
		{ label: "Rewrite billing", x: 0.9, y: 0.3 },
		{ label: "Onboarding tour", x: 0.45, y: 0.6 },
	],
}).pipe(Result.getOrThrow);
