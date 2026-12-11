import {
	families as registeredFamilies,
	type DiagramFamily,
	type DiagramTypeValue,
} from "./family-registry";

export * from "./flowchart";
export { buildCanonicalDocument, canonicalDocumentFromDiagram } from "./build/build-document";
export type {
	CanonicalDiagram,
	CanonicalDiagramDocument,
	DiagramTypeValue,
	FamilyBuildResult,
} from "./family-registry";

export type FamilySummary = {
	readonly [Type in DiagramTypeValue]: {
		readonly type: Type;
		readonly operation: Extract<DiagramFamily, { readonly type: Type }>["operation"];
		readonly label: string;
	};
}[DiagramTypeValue];

export const families: readonly FamilySummary[] = registeredFamilies;
export { createCanvas } from "./canvas/create-canvas";
export * from "./canvas/create-canvas-schemas";
export { applyDiagramPatch } from "./patch/apply-patch";
export * from "./patch/patch-schemas";
export { searchIcons } from "./icons/search-icons";
export * from "./icons/search-icons-schemas";
export type {
	ChartDiagram,
	ChartValidationError,
	ChartValidationIssue,
} from "./families/chart/document";
export type { ClassDiagram, ClassValidationIssue } from "./families/class/document/class-schemas";
export type { ClassValidationError } from "./families/class/document/validation";
export type { ErDiagram, ErValidationError, ErValidationIssue } from "./families/er/document";
export type {
	GanttDiagram,
	GanttValidationError,
	GanttValidationIssue,
} from "./families/gantt/document";
export type {
	JourneyDiagram,
	JourneyValidationError,
	JourneyValidationIssue,
} from "./families/journey/document";
export type { Mindmap, MindmapInputError, MindmapTopic } from "./families/mindmap/document";
export type {
	OrgChartDiagram,
	OrgChartValidationError,
	OrgChartValidationIssue,
} from "./families/org-chart/document";
export type {
	QuadrantDiagram,
	QuadrantValidationError,
	QuadrantValidationIssue,
} from "./families/quadrant/document";
export type {
	SankeyDiagram,
	SankeyValidationError,
	SankeyValidationIssue,
} from "./families/sankey/document";
export type {
	SequenceDiagram,
	SequenceValidationError,
	SequenceValidationIssue,
} from "./families/sequence/document";
export type {
	StateMachineDiagram,
	StateMachineValidationError,
	StateMachineValidationIssue,
} from "./families/state-machine/document";
export type {
	TimelineDiagram,
	TimelineValidationError,
	TimelineValidationIssue,
} from "./families/timeline/document";
export type {
	VennDiagram,
	VennValidationError,
	VennValidationIssue,
} from "./families/venn/document";
export type { WireframeValidationError } from "./families/wireframe/document/validation";
export type {
	WireframeAlignment,
	WireframeComponent,
	WireframeComponentType,
	WireframeDiagram,
	WireframeValidationIssue,
} from "./families/wireframe/document/wireframe-schemas";
