import { Result } from "effect";
import { parseFlowchartDiagram } from "./diagram-validation";
import { flowchartDiagramType } from "./diagram-schemas";

export const flowchartFixture = parseFlowchartDiagram({
	id: "onboarding-flow",
	title: "Sketchi onboarding decision flow",
	type: flowchartDiagramType,
	nodes: [
		{ id: "prompt", label: "Prompt received", kind: "start" },
		{ id: "requirements", label: "Extract requirements", kind: "process" },
		{ id: "clear", label: "Scope clear?", kind: "decision" },
		{ id: "draft", label: "Draft typed IR", kind: "process" },
		{ id: "review", label: "Review diagram", kind: "end" },
	],
	edges: [
		{ id: "prompt-requirements", source: "prompt", target: "requirements" },
		{ id: "requirements-clear", source: "requirements", target: "clear" },
		{ id: "clear-draft", source: "clear", target: "draft", label: "yes" },
		{
			id: "clear-review",
			source: "clear",
			target: "review",
			label: "no",
		},
		{ id: "draft-review", source: "draft", target: "review" },
	],
	layout: {
		direction: "TB",
		edgeRouting: "orthogonal",
	},
}).pipe(Result.getOrThrow);
