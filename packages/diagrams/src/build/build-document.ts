import type { BuildRejection } from "./family-build-pipeline";
import { Effect } from "effect";
import { type FlowchartDiagram } from "../families/flowchart/document/diagram-schemas";
import {
	DIAGRAM_TYPES,
	familyForType,
	type CanonicalDiagram,
	type CanonicalDiagramDocument,
	type DiagramTypeValue,
	type FamilyBuildResult,
} from "../family-registry";
import { buildFamily } from "./run-family-build";
import { type BuildRuntimeEnvironment } from "./host-environment";

import { type BuildOptions } from "./artifact-delivery";

import { type ArtifactStorage } from "../artifacts/artifact-storage";

export function isCanonicalDocumentType(value: unknown): value is DiagramTypeValue {
	return DIAGRAM_TYPES.some((type) => type === value);
}

export function buildCanonicalDocument(
	document: CanonicalDiagramDocument,
	options?: BuildOptions,
): Effect.Effect<
	FamilyBuildResult,
	BuildRejection<FamilyBuildResult>,
	ArtifactStorage | BuildRuntimeEnvironment
> {
	return buildFamily(familyForType(document.type))({
		spec: document.spec,
		...(options ? { options } : {}),
	});
}

export function canonicalDocumentFromDiagram(
	diagram: Exclude<CanonicalDiagram, FlowchartDiagram>,
): CanonicalDiagramDocument {
	return familyForType(diagram.type).toDocument(diagram);
}
