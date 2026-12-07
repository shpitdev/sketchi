import { PublishedBuildIssue } from "../../build/build-issue";
import { Array } from "effect";
import { defineBuild } from "../../build/define-family-build";
import {
	VennDocument,
	counts,
	VennDiagram,
	VennValidationError,
	VennValidationIssueCodeSchema,
	normalizeVenn,
	validateVennDiagram,
	resolveVennShorthand,
} from "./document";
import { renderVennDiagram } from "./render";

export const vennBuild = defineBuild({
	publishedIssues: PublishedBuildIssue,
	name: "venn",
	document: VennDocument,
	normalized: VennDiagram,
	tool: VennDocument.mapFields(({ style: _style, ...fields }) => fields),
	error: VennValidationError,
	issueCodes: VennValidationIssueCodeSchema,
	invalidStatus: "invalid_venn_diagram",
	shorthand: resolveVennShorthand,
	normalize: normalizeVenn,
	check: validateVennDiagram,
	issues: (error) =>
		Array.map(error.issues, (entry) => ({
			code: entry.code,
			severity: "error",
			stage: "input",
			ref: { kind: "request", path: `spec.${entry.path}` },
			message: entry.message,
			hint: entry.hint,
		})),
	counts,
	render: renderVennDiagram,
	renderHint: "Repair the sets and regions and retry.",
});
