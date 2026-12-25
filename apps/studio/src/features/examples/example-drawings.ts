import { convertSceneToExcalidraw } from "@sketchi/drawing/excalidraw";
import { flowchartDiagramFromSpec } from "@sketchi/diagrams/families/flowchart/document/diagram-from-document";
import type { FlowchartDocument } from "@sketchi/diagrams/families/flowchart/document/document-schemas";
import { renderFlowchartDiagram } from "@sketchi/diagrams/families/flowchart/render";
import { renderMindmap } from "@sketchi/diagrams/families/mindmap/render";
import { mindmapFixture } from "@sketchi/diagrams/families/mindmap/sample-mindmap";

import type { ExampleId } from "./examples";

const HOW_IT_WORKS: FlowchartDocument = {
	title: "How Sketchi works",
	nodes: {
		describe: "You describe a diagram",
		where: "Where are you working?",
		playground: "Playground draws it",
		"playground-state": "Shareable link, no account",
		agent: "Your agent calls Sketchi",
		"agent-state": "Your machine keeps the file",
		result: "A real, editable diagram",
	},
	edges: [
		["describe", "where"],
		["where", "playground", "in the app"],
		["playground", "playground-state"],
		["where", "agent", "in your agent"],
		["agent", "agent-state"],
		["playground-state", "result"],
		["agent-state", "result"],
	],
};

const SCENES = {
	"how-it-works": () => renderFlowchartDiagram(flowchartDiagramFromSpec(HOW_IT_WORKS)),
	"public-mindmap": () => renderMindmap(mindmapFixture),
} satisfies Record<ExampleId, () => unknown>;

export const drawExample = (id: ExampleId) => convertSceneToExcalidraw(SCENES[id]());
