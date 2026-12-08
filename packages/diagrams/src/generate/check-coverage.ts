import { type CanonicalDiagram, familyForType } from "../family-registry";
import {
	type CoverageIssue,
	diagramText,
	quotedTextIssues,
	words,
} from "../families/request-coverage";
/**
 * Deterministic checks of a generated diagram against what its request states outright: quoted
 * text for every family, and whatever its family checks (see `FamilyCoverage`).
 */

/** What the request states outright that the diagram lacks, or nothing. */
export function checkRequestCoverage(request: string, diagram: CanonicalDiagram): CoverageIssue[] {
	return [
		...quotedTextIssues(request, diagram),
		...(familyForType(diagram.type).coverage?.check(request, diagram) ?? []),
	];
}

/** How many words a diagram shows, to tell a repair that drops content from one that adds it. */
const diagramContentSize = (diagram: CanonicalDiagram) => words(diagramText(diagram)).length;

/**
 * Whether a repair keeps what the original diagram drew of the request. A family without its own
 * check keeps it when the repair shows at least as many words; one that deletes to pass does not.
 */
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
