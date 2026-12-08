import { Array } from "effect";
import { defineBuild } from "../../build/define-family-build";
import { PublishedBuildIssue } from "../../build/build-issue";
import {
	ClassDocument,
	ClassDiagram,
	ClassValidationIssueCodeSchema,
} from "./document/class-schemas";
import { ClassValidationError, validateClassDiagram } from "./document/validation";
import { normalizeClass } from "./document/normalize";
import { resolveClassShorthand } from "./document/resolve-shorthand";
import { counts } from "./document/diagram-counts";
import { renderClassDiagram } from "./render";

/** Class authoring policy; shared build owns decoding, delivery and the response envelope. */
export const classBuild = defineBuild({
	name: "class",
	document: ClassDocument,
	normalized: ClassDiagram,
	tool: ClassDocument.mapFields(({ style: _style, ...fields }) => fields),
	error: ClassValidationError,
	issueCodes: ClassValidationIssueCodeSchema,
	publishedIssues: PublishedBuildIssue,
	invalidStatus: "invalid_class_diagram",
	shorthand: resolveClassShorthand,
	normalize: normalizeClass,
	check: validateClassDiagram,
	counts,
	issues: (error) =>
		Array.map(error.issues, (entry) => ({
			code: entry.code,
			severity: "error",
			stage: "input",
			ref: { kind: "request", path: `spec.${entry.path}` },
			message: entry.message,
			hint: entry.hint,
		})),
	render: renderClassDiagram,
	renderHint: "Shorten class or member names, or split the model, and retry buildClassDiagram.",
});
