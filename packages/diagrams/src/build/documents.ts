import { Effect } from "effect";
import { type FlowchartDiagram } from "../families/flowchart/document";
import {
	DIAGRAM_TYPES,
	familyForType,
	type CanonicalDiagram,
	type CanonicalDiagramDocument,
	type DiagramTypeValue,
	type FamilyBuildResult,
} from "../family";
import { buildFamily } from "./builds";
import { type BuildRuntimeEnvironment } from "./runtime";

import { type BuildOptions } from "./result";

import { type ArtifactStorage } from "./artifacts";

export function isCanonicalDocumentType(value: unknown): value is DiagramTypeValue {
	return DIAGRAM_TYPES.some((type) => type === value);
}

/** Build an authored document using the family's existing operation. */
export function buildCanonicalDocument(
	document: CanonicalDiagramDocument,
	options?: BuildOptions,
): Effect.Effect<
	FamilyBuildResult,
	import("./operation").BuildRejection<FamilyBuildResult>,
	ArtifactStorage | BuildRuntimeEnvironment
> {
	return buildFamily(familyForType(document.type))({
		spec: document.spec,
		...(options ? { options } : {}),
	});
}

/**
 * The canonical document for a validated core diagram, for example a
 * generated candidate about to be built and persisted. A flowchart has no
 * such conversion: it is written as its document.
 */
export function canonicalDocumentFromDiagram(
	diagram: Exclude<CanonicalDiagram, FlowchartDiagram>,
): CanonicalDiagramDocument {
	return familyForType(diagram.type).toDocument(diagram);
}
