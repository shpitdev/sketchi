import { type CanvasSpec } from "@sketchi/drawing";
import { convertSceneToExcalidraw } from "@sketchi/drawing/excalidraw";
import { flowchartDiagramFromSpec } from "@sketchi/diagrams/families/flowchart/document";
import { type FlowchartDocument } from "@sketchi/diagrams/families/flowchart/document";
import { mindmapFixture } from "@sketchi/diagrams/families/mindmap/fixtures";
import { renderFlowchartDiagram } from "@sketchi/diagrams/families/flowchart/render";
import { renderMindmap } from "@sketchi/diagrams/families/mindmap/render";

import { DrawingEditor } from "@sketchi/editor-surface";
import { createFileRoute, Link } from "@tanstack/react-router";

import { StudioHeader } from "@/components/studio-header";

export const Route = createFileRoute("/examples/$exampleId")({
	component: ExampleRoute,
});

interface CuratedExample {
	blurb: string;
	render: () => CanvasSpec;
	title: string;
}

/**
 * Curated, read-only diagrams that the docs link to. They're authored as real
 * canonical FlowchartDocument values and rendered from the same normalized core
 * diagram used by buildFlowchart, so "how it works" stays contract-accurate
 * without persisting a new artifact for every page view.
 */
const EXAMPLES: Record<string, CuratedExample> = {
	"public-mindmap": {
		title: "Public mindmap generation",
		blurb: "Generated from a semantic nested topic hierarchy — pan and zoom to inspect it.",
		render: () => renderMindmap(mindmapFixture),
	},
	"how-it-works": {
		title: "How Sketchi works",
		blurb: "Read-only — pan and zoom, but nothing you change is saved.",
		render: () => renderFlowchartDiagram(flowchartDiagramFromSpec(HOW_IT_WORKS)),
	},
};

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

type ExampleDrawing = ReturnType<typeof convertSceneToExcalidraw>;

/** Curated fixtures never change, so each is drawn on its first view and reused. */
const drawings = new Map<string, ExampleDrawing>();

function exampleDrawing(exampleId: string, example: CuratedExample): ExampleDrawing {
	let drawing = drawings.get(exampleId);
	if (!drawing) {
		drawing = convertSceneToExcalidraw(example.render());
		drawings.set(exampleId, drawing);
	}
	return drawing;
}

function ExampleRoute() {
	const { exampleId } = Route.useParams();
	const example = EXAMPLES[exampleId];
	const drawing = example ? exampleDrawing(exampleId, example) : null;

	return (
		<main className="artifact-view">
			<StudioHeader className="studio-header--ruled">
				{example && drawing ? <span className="studio__note">{example.blurb}</span> : null}
				<Link className="studio-header__link" to="/">
					Playground
				</Link>
			</StudioHeader>

			<section className="artifact-view__stage">
				{example && drawing ? (
					<DrawingEditor
						title={example.title}
						revision={exampleId}
						scene={drawing}
						viewModeEnabled={true}
						zenModeEnabled={true}
					/>
				) : (
					<p className="artifact-view__message artifact-view__message--error">
						That example doesn&rsquo;t exist.
					</p>
				)}
			</section>
		</main>
	);
}
