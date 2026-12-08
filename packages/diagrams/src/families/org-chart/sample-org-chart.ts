import { Result } from "effect";
import { parseOrgChartDiagram, orgChartDiagramType } from "./document";

export const orgChartFixture = parseOrgChartDiagram({
	id: "startup-team",
	title: "Startup team",
	type: orgChartDiagramType,
	people: [
		{ id: "ada", name: "Ada Lovelace", title: "Chief Executive Officer", department: "Executive" },
		{
			id: "grace",
			name: "Grace Hopper",
			title: "Executive Assistant",
			department: "Executive",
			manager: "ada",
			assistant: true,
		},
		{
			id: "linus",
			name: "Linus Torvalds",
			title: "Chief Technology Officer",
			department: "Engineering",
			manager: "ada",
		},
		{
			id: "margaret",
			name: "Margaret Hamilton",
			title: "Engineering Manager",
			department: "Engineering",
			manager: "linus",
		},
		{
			id: "ken",
			name: "Ken Thompson",
			title: "Platform Engineer",
			department: "Engineering",
			manager: "linus",
		},
		{
			id: "radia",
			name: "Radia Perlman",
			title: "Head of Product",
			department: "Product",
			manager: "ada",
		},
		{
			id: "don",
			name: "Don Norman",
			title: "Product Designer",
			department: "Product",
			manager: "radia",
		},
	],
	dottedLines: [{ id: "ken-to-radia", report: "ken", manager: "radia" }],
}).pipe(Result.getOrThrow);
