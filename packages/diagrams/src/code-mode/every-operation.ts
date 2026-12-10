import { type ArtifactStorage } from "../artifacts/artifact-storage";
import { buildResponse } from "../build/family-build-pipeline";
import { type BuildRuntimeEnvironment } from "../build/host-environment";
import { buildFamily } from "../build/run-family-build";
import { type DiagramFamily, families, familyForType } from "../family-registry";
import { createCanvasOperation, type CreateCanvasOperation } from "./canvas-operation";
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
	type BuildFlowchartOperation,
	editFlowchartOperation,
	type EditFlowchartOperation,
	getArtifactOperation,
	type GetArtifactOperation,
} from "./flowchart-operations";
import { type CodeModeOperation } from "./operation";
import { type GuideExample, type RankedLine } from "./operation-docs";
import { applyDiagramPatchOperation, type ApplyDiagramPatchOperation } from "./patch-operation";
import { searchIconsOperation, type SearchIconsOperation } from "./search-icons-operation";
import { type OperationDeclarations } from "./type-declarations";

export type { ApplyDiagramPatchOperation, CreateCanvasOperation, SearchIconsOperation };

type OtherFamily = Exclude<DiagramFamily, { readonly operation: "buildFlowchart" }>;
type OtherFamilyFor<Name> = Extract<OtherFamily, { readonly operation: Name }>;

export type FamilyOperation<Name extends OtherFamily["operation"]> = CodeModeOperation<
	"build",
	Name,
	OtherFamilyFor<Name>["contracts"]["input"],
	OtherFamilyFor<Name>["contracts"]["output"]["Type"],
	ArtifactStorage | BuildRuntimeEnvironment
>;

type FamilyOperations = {
	[Name in OtherFamily["operation"]]: FamilyOperation<Name>;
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

const otherFamilyOperations: FamilyOperations = {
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
};

type FamilyOperationTuple<Families extends readonly OtherFamily[]> = {
	[Index in keyof Families]: FamilyOperation<Families[Index]["operation"]>;
};
type OtherFamilies = typeof families extends readonly [
	{ readonly operation: "buildFlowchart" },
	...infer Rest extends readonly OtherFamily[],
]
	? Rest
	: never;
const otherFamilies: OtherFamilies = families.slice(1) as OtherFamilies;

export type EveryOperation = readonly [
	BuildFlowchartOperation,
	EditFlowchartOperation,
	...FamilyOperationTuple<typeof otherFamilies>,
	CreateCanvasOperation,
	GetArtifactOperation,
	ApplyDiagramPatchOperation,
	SearchIconsOperation,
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
