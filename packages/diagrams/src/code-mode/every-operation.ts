import { type ArtifactStorage } from "../artifacts/artifact-storage";
import { buildResponse } from "../build/family-build-pipeline";
import { type BuildRuntimeEnvironment } from "../build/host-environment";
import { buildFamily } from "../build/run-family-build";
import { type DiagramFamily, families, familyForType } from "../family-registry";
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

type FamilyOperations = {
	[F in OtherFamily as F["operation"]]: CodeModeOperation<
		"build",
		F["operation"],
		F["contracts"]["input"],
		F["contracts"]["output"]["Type"],
		ArtifactStorage | BuildRuntimeEnvironment
	>;
};

const guideExamples = (family: OtherFamily): readonly GuideExample[] =>
	"example" in family.docs ? [{ topic: "examples", rank: 40, example: family.docs.example }] : [];

const issueLines = (family: OtherFamily): readonly RankedLine[] =>
	family.type === "mindmap"
		? [
				{
					rank: 60,
					line: "- mindmap: the topic hierarchy exceeds structural limits or is not a valid rooted tree.",
				},
			]
		: [];

function otherFamilyOperation<F extends OtherFamily>(
	family: F,
	declarations: OperationDeclarations,
) {
	const build = buildFamily<F>(family);
	const hint = family.docs.codeHint;
	return familyOperation<
		F["operation"],
		F["contracts"]["input"],
		F["contracts"]["output"]["Type"],
		ArtifactStorage | BuildRuntimeEnvironment
	>({
		operation: family.operation,
		request: family.contracts.input,
		docs: family.docs,
		declarations,
		codeParameter: {
			kind: "builderSpec",
			rank: family.docs.fastPathOrder,
			line: `- ${family.operation}${hint ? ` (${hint})` : ""}: ${family.docs.fastPath}`,
		},
		guideExamples: guideExamples(family),
		issueLines: issueLines(family),
		build: (input) => buildResponse(build(input)),
	});
}

const otherFamilyOperations = {
	buildMindmap: otherFamilyOperation(familyForType("mindmap"), buildMindmapDeclarations),
	buildSequenceDiagram: otherFamilyOperation(
		familyForType("sequence"),
		buildSequenceDiagramDeclarations,
	),
	buildTimeline: otherFamilyOperation(familyForType("timeline"), buildTimelineDeclarations),
	buildChart: otherFamilyOperation(familyForType("chart"), buildChartDeclarations),
	buildStateMachine: otherFamilyOperation(
		familyForType("state-machine"),
		buildStateMachineDeclarations,
	),
	buildGantt: otherFamilyOperation(familyForType("gantt"), buildGanttDeclarations),
	buildErDiagram: otherFamilyOperation(familyForType("er"), buildErDiagramDeclarations),
	buildClassDiagram: otherFamilyOperation(familyForType("class"), buildClassDiagramDeclarations),
	buildOrgChart: otherFamilyOperation(familyForType("org-chart"), buildOrgChartDeclarations),
	buildVennDiagram: otherFamilyOperation(familyForType("venn"), buildVennDiagramDeclarations),
	buildJourneyMap: otherFamilyOperation(familyForType("journey"), buildJourneyMapDeclarations),
	buildSankey: otherFamilyOperation(familyForType("sankey"), buildSankeyDeclarations),
	buildWireframe: otherFamilyOperation(familyForType("wireframe"), buildWireframeDeclarations),
	buildQuadrantChart: otherFamilyOperation(
		familyForType("quadrant"),
		buildQuadrantChartDeclarations,
	),
} satisfies FamilyOperations;

type FamilyOperationTuple<Families extends readonly OtherFamily[]> = {
	[Index in keyof Families]: FamilyOperations[Families[Index]["operation"]];
};
const [, ...otherFamilies] = families;

export type EveryOperation = readonly [
	typeof buildFlowchartOperation,
	typeof editFlowchartOperation,
	FamilyOperations["buildMindmap"],
	FamilyOperations["buildSequenceDiagram"],
	FamilyOperations["buildTimeline"],
	FamilyOperations["buildChart"],
	FamilyOperations["buildStateMachine"],
	FamilyOperations["buildGantt"],
	FamilyOperations["buildErDiagram"],
	FamilyOperations["buildClassDiagram"],
	FamilyOperations["buildOrgChart"],
	FamilyOperations["buildVennDiagram"],
	FamilyOperations["buildJourneyMap"],
	FamilyOperations["buildSankey"],
	FamilyOperations["buildWireframe"],
	FamilyOperations["buildQuadrantChart"],
	typeof createCanvasOperation,
	typeof getArtifactOperation,
	typeof applyDiagramPatchOperation,
	typeof searchIconsOperation,
];

/** Every operation of the package, in the order the sandbox's `sketchi` client declares them. */
export const everyOperation: EveryOperation = [
	buildFlowchartOperation,
	editFlowchartOperation,
	// map preserves the registry tuple's order and length.
	...(otherFamilies.map(
		({ operation }) => otherFamilyOperations[operation],
	) as FamilyOperationTuple<typeof otherFamilies>),
	createCanvasOperation,
	getArtifactOperation,
	applyDiagramPatchOperation,
	searchIconsOperation,
];
