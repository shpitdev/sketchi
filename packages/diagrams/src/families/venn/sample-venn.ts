import { Result } from "effect";
import { parseVennDiagram, vennDiagramType } from "./document";

export const vennFixture = parseVennDiagram({
	id: "product-team-skills",
	title: "Product team skills",
	type: vennDiagramType,
	sets: [
		{ id: "design", label: "Design" },
		{ id: "engineering", label: "Engineering" },
		{ id: "product", label: "Product" },
	],
	regions: [
		{ sets: ["design"], items: ["Visual design", "Prototyping"] },
		{ sets: ["engineering"], items: ["System design", "Code review"] },
		{ sets: ["product"], items: ["Roadmapping", "Pricing"] },
		{ sets: ["design", "engineering"], items: ["Design systems"] },
		{ sets: ["design", "product"], items: ["User research"] },
		{ sets: ["engineering", "product"], items: ["Technical specs"] },
		{ sets: ["design", "engineering", "product"], label: "Shared", items: ["Customer empathy"] },
	],
}).pipe(Result.getOrThrow);
