import type { CanvasSpec } from "@sketchi/drawing";
import { Result, Schema } from "effect";
import { chartDescriptor } from "./families/chart/family";
import { classDiagramDescriptor } from "./families/class/family";
import { erDiagramDescriptor } from "./families/er/family";
import { flowchartDescriptor } from "./families/flowchart/family";
import { ganttDescriptor } from "./families/gantt/family";
import { journeyMapDescriptor } from "./families/journey/family";
import { mindmapDescriptor } from "./families/mindmap/family";
import { orgChartDescriptor } from "./families/org-chart/family";
import { quadrantChartDescriptor } from "./families/quadrant/family";
import { sankeyDescriptor } from "./families/sankey/family";
import { sequenceDiagramDescriptor } from "./families/sequence/family";
import { stateMachineDescriptor } from "./families/state-machine/family";
import { timelineDescriptor } from "./families/timeline/family";
import { vennDiagramDescriptor } from "./families/venn/family";
import { wireframeDescriptor } from "./families/wireframe/family";

export const families: readonly [
	typeof flowchartDescriptor,
	typeof mindmapDescriptor,
	typeof sequenceDiagramDescriptor,
	typeof timelineDescriptor,
	typeof chartDescriptor,
	typeof stateMachineDescriptor,
	typeof ganttDescriptor,
	typeof erDiagramDescriptor,
	typeof classDiagramDescriptor,
	typeof orgChartDescriptor,
	typeof vennDiagramDescriptor,
	typeof journeyMapDescriptor,
	typeof sankeyDescriptor,
	typeof wireframeDescriptor,
	typeof quadrantChartDescriptor,
] = [
	flowchartDescriptor,
	mindmapDescriptor,
	sequenceDiagramDescriptor,
	timelineDescriptor,
	chartDescriptor,
	stateMachineDescriptor,
	ganttDescriptor,
	erDiagramDescriptor,
	classDiagramDescriptor,
	orgChartDescriptor,
	vennDiagramDescriptor,
	journeyMapDescriptor,
	sankeyDescriptor,
	wireframeDescriptor,
	quadrantChartDescriptor,
];

export type DiagramFamily = (typeof families)[number];
export type DiagramTypeValue = DiagramFamily["type"];
export type FamilyBuildOperation = DiagramFamily["operation"];
export type FamilyBuildResult = DiagramFamily["contracts"]["output"]["Type"];
export const DIAGRAM_TYPES = families.map((family) => family.type);
export type FamilyInvalidStatus = DiagramFamily["build"]["contracts"]["invalidStatus"];
export function isFamilyInvalidStatus(status: string): status is FamilyInvalidStatus {
	return families.some((family) => family.build.contracts.invalidStatus === status);
}
export const FAMILY_BUILD_OPERATIONS = families.map((family) => family.operation);
export const CanonicalDiagramSchema = Schema.Union(
	families.map((family) => family.canonical.schema),
).pipe(Schema.toTaggedUnion("type"));
export type CanonicalDiagram = DiagramFamily["canonical"]["schema"]["Type"];
export type CanonicalValidationError = DiagramFamily["validationError"]["Type"];

export function familyForType<Type extends DiagramTypeValue>(
	type: Type,
): Extract<DiagramFamily, { readonly type: Type }> {
	const family = families.find(
		(family): family is Extract<DiagramFamily, { readonly type: Type }> => family.type === type,
	);
	if (!family) throw new Error(`Unknown diagram family: ${type}`);
	return family;
}
export function validateCanonicalDiagram(
	diagram: CanonicalDiagram,
): Result.Result<CanonicalDiagram, CanonicalValidationError> {
	return familyForType(diagram.type).canonical.validate(diagram);
}
export function parseCanonicalDiagram(
	input: unknown,
): Result.Result<CanonicalDiagram, Schema.SchemaError | CanonicalValidationError> {
	if (typeof input === "object" && input !== null && "type" in input) {
		const owner = families.find((entry) => entry.type === input.type);
		if (owner && "prepare" in owner) {
			const prepared: Result.Result<unknown, CanonicalValidationError | Schema.SchemaError> =
				owner.prepare({
					spec: input,
				});
			if (Result.isFailure(prepared)) return Result.fail(prepared.failure);
		}
	}
	return Result.flatMap(
		Schema.decodeUnknownResult(CanonicalDiagramSchema, { errors: "all" })(input),
		validateCanonicalDiagram,
	);
}
export function renderDiagram(
	diagram: CanonicalDiagram,
): Result.Result<CanvasSpec, CanonicalValidationError | Schema.SchemaError> {
	return familyForType(diagram.type).canonical.render(diagram);
}

export type CanonicalDiagramDocument = DiagramFamily["document"]["Type"];
