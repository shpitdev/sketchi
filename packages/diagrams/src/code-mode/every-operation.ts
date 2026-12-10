import { type ArtifactStorage } from "../artifacts/artifact-storage";
import { buildResponse } from "../build/family-build-pipeline";
import { type BuildRuntimeEnvironment } from "../build/host-environment";
import { buildFamily } from "../build/run-family-build";
import { type DiagramFamily, families } from "../family-registry";
import { createCanvasOperation } from "./canvas-operation";
import { buildChartDeclarations } from "./declarations/build-chart.generated";
import { buildClassDiagramDeclarations } from "./declarations/build-class-diagram.generated";
import { buildErDiagramDeclarations } from "./declarations/build-er-diagram.generated";
import { buildGanttDeclarations } from "./declarations/build-gantt.generated";
import { buildJourneyMapDeclarations } from "./declarations/build-journey-map.generated";
import { buildMindmapDeclarations } from "./declarations/build-mindmap.generated";
import { buildOrgChartDeclarations } from "./declarations/build-org-chart.generated";
import { buildQuadrantChartDeclarations } from "./declarations/build-quadrant-chart.generated";
import { buildSankeyDeclarations } from "./declarations/build-sankey.generated";
import { buildSequenceDiagramDeclarations } from "./declarations/build-sequence-diagram.generated";
import { buildStateMachineDeclarations } from "./declarations/build-state-machine.generated";
import { buildTimelineDeclarations } from "./declarations/build-timeline.generated";
import { buildVennDiagramDeclarations } from "./declarations/build-venn-diagram.generated";
import { buildWireframeDeclarations } from "./declarations/build-wireframe.generated";
import { familyOperation } from "./family-operation";
import {
	buildFlowchartOperation,
	editFlowchartOperation,
	getArtifactOperation,
} from "./flowchart-operations";
import { type CodeModeOperation } from "./operation";
import { type GuideExample, type RankedLine } from "./operation-docs";
import { applyDiagramPatchOperation } from "./patch-operation";
import { searchIconsOperation } from "./search-icons-operation";
import { type OperationDeclarations } from "./type-declarations";

type OtherFamily = Exclude<DiagramFamily, { readonly operation: "buildFlowchart" }>;

// A family added to the registry without declarations fails typechecking here.
const declarations: Record<OtherFamily["operation"], OperationDeclarations> = {
	buildMindmap: buildMindmapDeclarations,
	buildSequenceDiagram: buildSequenceDiagramDeclarations,
	buildTimeline: buildTimelineDeclarations,
	buildChart: buildChartDeclarations,
	buildStateMachine: buildStateMachineDeclarations,
	buildGantt: buildGanttDeclarations,
	buildErDiagram: buildErDiagramDeclarations,
	buildClassDiagram: buildClassDiagramDeclarations,
	buildOrgChart: buildOrgChartDeclarations,
	buildVennDiagram: buildVennDiagramDeclarations,
	buildJourneyMap: buildJourneyMapDeclarations,
	buildSankey: buildSankeyDeclarations,
	buildWireframe: buildWireframeDeclarations,
	buildQuadrantChart: buildQuadrantChartDeclarations,
};

const guideExamples = (family: OtherFamily): readonly GuideExample[] =>
	"example" in family.docs
		? [
				{
					topic: "examples",
					rank: 40,
					example: {
						title: "Checkout sequence diagram",
						language: "js",
						code: family.docs.example,
					},
				},
			]
		: [];

const issueLines = (family: OtherFamily): readonly RankedLine[] =>
	family.type === "mindmap"
		? [
				{
					rank: 60,
					line: "- mindmap: the topic hierarchy exceeds structural limits or is not a valid rooted tree.",
				},
			]
		: [];

const otherFamilyOperations = families
	.filter((family): family is OtherFamily => family.operation !== "buildFlowchart")
	.map((family) => {
		const build = buildFamily(family);
		const hint = family.docs.codeHint;
		return familyOperation({
			operation: family.operation,
			docs: family.docs,
			declarations: declarations[family.operation],
			codeParameter: {
				kind: "builderSpec",
				rank: family.docs.fastPathOrder,
				line: `- ${family.operation}${hint ? ` (${hint})` : ""}: ${family.docs.fastPath}`,
			},
			guideExamples: guideExamples(family),
			issueLines: issueLines(family),
			build: (input) => buildResponse(build(input)),
		});
	});

/** Every operation of the package, in the order the sandbox's `sketchi` client declares them. */
export const everyOperation: readonly CodeModeOperation<
	ArtifactStorage | BuildRuntimeEnvironment
>[] = [
	buildFlowchartOperation,
	editFlowchartOperation,
	...otherFamilyOperations,
	createCanvasOperation,
	getArtifactOperation,
	applyDiagramPatchOperation,
	searchIconsOperation,
];
