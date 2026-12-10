import { type CanonicalDiagram, familyForType } from "@sketchi/diagrams/family-registry";
import {
	type CoverageIssue,
	diagramText,
	quotedTextIssues,
	words,
} from "@sketchi/diagrams/families/request-coverage";

export function checkRequestCoverage(request: string, diagram: CanonicalDiagram): CoverageIssue[] {
	return [
		...quotedTextIssues(request, diagram),
		...(familyForType(diagram.type).coverage?.check(request, diagram) ?? []),
	];
}

const diagramContentSize = (diagram: CanonicalDiagram) => words(diagramText(diagram)).length;

export function keepsStatedStructure(
	request: string,
	original: CanonicalDiagram,
	repaired: CanonicalDiagram,
): boolean {
	const coverage = familyForType(original.type).coverage;
	return coverage
		? coverage.keeps(request, original, repaired)
		: diagramContentSize(repaired) >= diagramContentSize(original);
}
