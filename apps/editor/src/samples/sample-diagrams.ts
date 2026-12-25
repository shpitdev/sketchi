import { chartFixture } from "@sketchi/diagrams/families/chart/sample-chart";
import { classFixture } from "@sketchi/diagrams/families/class/document/sample-class-diagram";
import { erFixture } from "@sketchi/diagrams/families/er/sample-er";
import { flowchartFixture } from "@sketchi/diagrams/families/flowchart/document/sample-flowchart";
import {
	deployPipelineLogoFlowchart,
	pharmaBatchDispositionFlowchart,
} from "@sketchi/diagrams/families/flowchart/fixtures";
import { ganttFixture } from "@sketchi/diagrams/families/gantt/sample-gantt";
import { journeyFixture } from "@sketchi/diagrams/families/journey/sample-journey";
import { mindmapFixture } from "@sketchi/diagrams/families/mindmap/sample-mindmap";
import { orgChartFixture } from "@sketchi/diagrams/families/org-chart/sample-org-chart";
import { quadrantFixture } from "@sketchi/diagrams/families/quadrant/sample-quadrant";
import { sankeyFixture } from "@sketchi/diagrams/families/sankey/sample-sankey";
import { sequenceFixture } from "@sketchi/diagrams/families/sequence/sample-sequence";
import { stateMachineFixture } from "@sketchi/diagrams/families/state-machine/sample-state-machine";
import { timelineFixture } from "@sketchi/diagrams/families/timeline/sample-timeline";
import { vennFixture } from "@sketchi/diagrams/families/venn/sample-venn";
import { wireframeFixture } from "@sketchi/diagrams/families/wireframe/document/sample-wireframe";
import {
	type CanonicalDiagram,
	DIAGRAM_TYPES,
	parseCanonicalDiagram,
	renderDiagram,
} from "@sketchi/diagrams/family-registry";
import { type CanvasIconAsset, embedCanvasIcons } from "@sketchi/drawing";
import { convertSceneToExcalidraw } from "@sketchi/drawing/excalidraw";
import type { DrawingScene } from "@sketchi/editor-surface/scene-editor";
import { Result } from "effect";

import cloudflare from "./logos/cloudflare.svg?raw";
import docker from "./logos/docker.svg?raw";
import github from "./logos/github.svg?raw";
import vitest from "./logos/vitest.svg?raw";
import { withSourceTexts } from "./source-texts";

const LOGOS: ReadonlyMap<string, CanvasIconAsset> = new Map([
	["cloudflare", { name: "Cloudflare", svg: cloudflare }],
	["docker", { name: "Docker", svg: docker }],
	["github", { name: "GitHub", svg: github }],
	["vitest", { name: "Vitest", svg: vitest }],
]);

const DIAGRAMS: readonly CanonicalDiagram[] = [
	pharmaBatchDispositionFlowchart,
	flowchartFixture,
	deployPipelineLogoFlowchart,
	mindmapFixture,
	sequenceFixture,
	timelineFixture,
	chartFixture,
	stateMachineFixture,
	ganttFixture,
	erFixture,
	classFixture,
	orgChartFixture,
	vennFixture,
	journeyFixture,
	sankeyFixture,
	wireframeFixture,
	quadrantFixture,
];

export interface Sample {
	readonly diagram: CanonicalDiagram;
	readonly scene: DrawingScene;
}

const rendered = (diagram: CanonicalDiagram): Sample => ({
	diagram,
	scene: parseCanonicalDiagram(diagram).pipe(
		Result.flatMap(renderDiagram),
		Result.map((canvas) => embedCanvasIcons(canvas, (slug) => LOGOS.get(slug)).scene),
		Result.map((canvas) => withSourceTexts(convertSceneToExcalidraw(canvas), diagram)),
		// A bundled sample that does not render is a defect in the sample itself.
		Result.getOrThrow,
	),
});

/** A build runs this file in `vite.config.ts` and gives the browser only this list, as JSON. */
export const SAMPLE_FAMILIES = DIAGRAM_TYPES.map((type) => ({
	samples: DIAGRAMS.filter((diagram) => diagram.type === type).map(rendered),
	type,
}));
