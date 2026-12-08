import { Result } from "effect";
import { parseGanttDiagram } from "./document";

export const ganttFixture = parseGanttDiagram({
	id: "release-plan",
	title: "Release plan",
	type: "gantt",
	tasks: [
		{ id: "design", label: "Design", start: "2026-03-02", end: "2026-03-06", phase: "Build" },
		{
			id: "api",
			label: "API",
			start: "2026-03-09",
			duration: 10,
			phase: "Build",
			dependsOn: ["design"],
			progress: 40,
		},
		{
			id: "web",
			label: "Web app",
			start: "2026-03-09",
			end: "2026-03-20",
			phase: "Build",
			dependsOn: ["design"],
		},
		{
			id: "qa",
			label: "QA",
			start: "2026-03-23",
			duration: 5,
			phase: "Launch",
			dependsOn: ["api", "web"],
		},
		{
			id: "release",
			label: "Release",
			start: "2026-03-30",
			milestone: true,
			phase: "Launch",
			dependsOn: ["qa"],
		},
	],
}).pipe(Result.getOrThrow);
