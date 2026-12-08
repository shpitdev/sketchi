import { Result } from "effect";
import { parseSankeyDiagram, sankeyDiagramType } from "./document";

export const sankeyFixture = parseSankeyDiagram({
	id: "cloud-budget",
	title: "Cloud budget",
	type: sankeyDiagramType,
	unit: "$k",
	nodes: [
		{ id: "engineering", label: "Engineering" },
		{ id: "data", label: "Data" },
		{ id: "marketing", label: "Marketing" },
		{ id: "compute", label: "Compute" },
		{ id: "storage", label: "Storage" },
		{ id: "databases", label: "Databases" },
		{ id: "networking", label: "Networking" },
	],
	links: [
		{ source: "engineering", target: "compute", value: 180 },
		{ source: "engineering", target: "databases", value: 60 },
		{ source: "engineering", target: "storage", value: 40 },
		{ source: "engineering", target: "networking", value: 25 },
		{ source: "data", target: "storage", value: 85 },
		{ source: "data", target: "compute", value: 70 },
		{ source: "data", target: "databases", value: 30 },
		{ source: "marketing", target: "compute", value: 12 },
		{ source: "marketing", target: "storage", value: 8 },
	],
}).pipe(Result.getOrThrow);
