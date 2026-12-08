import { Result } from "effect";
import { parseTimelineDiagram } from "./document";

export const timelineFixture = parseTimelineDiagram({
	id: "release-timeline",
	title: "Release milestones",
	type: "timeline",
	events: [
		{ id: "plan", label: "Scope agreed", date: "2026-09-01" },
		{
			id: "beta",
			label: "Public beta",
			date: "2026-09-15",
			description: "Collect feedback from early users.",
		},
		{ id: "release", label: "General availability", date: "2026-10-01", kind: "milestone" },
	],
}).pipe(Result.getOrThrow);
