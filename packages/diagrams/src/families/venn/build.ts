import { PublishedBuildIssue } from "../../build/build-issue";
import { familyBuildContracts } from "../../build/family-build-contracts";
import { familyBuildPipeline } from "../../build/family-build-pipeline";
import {
	always,
	alwaysRenders,
	belowQualityThreshold,
	expandSpecShorthand,
	fullMarks,
	keepQuality,
	normalizeThenCheck,
	noWarnings,
	qualityChecksAsIssues,
	requestSchemaIssues,
	specPathIssues,
	toolSchemaWithoutStyle,
} from "../../build/family-build-steps";
import {
	VennDocument,
	VennDiagram,
	VennValidationError,
	VennValidationIssueCodeSchema,
	normalizeVenn,
	validateVennDiagram,
	counts,
	resolveVennShorthand,
} from "./document";
import { renderVennDiagram } from "./render";

const vennContracts = familyBuildContracts({
	name: "venn",
	document: VennDocument,
	normalized: VennDiagram,
	tool: toolSchemaWithoutStyle(VennDocument),
	error: VennValidationError,
	issueCodes: VennValidationIssueCodeSchema,
	publishedIssues: PublishedBuildIssue,
	invalidStatus: "invalid_venn_diagram",
});

export const vennBuild = familyBuildPipeline(vennContracts, {
	prepare: expandSpecShorthand(resolveVennShorthand),
	toDiagram: normalizeThenCheck(normalizeVenn, validateVennDiagram),
	assess: fullMarks(counts),
	render: alwaysRenders(renderVennDiagram),
	assessScene: keepQuality,
	warnings: noWarnings,
	inputIssues: requestSchemaIssues("venn"),
	documentStatus: always("invalid_venn_diagram"),
	documentIssues: specPathIssues,
	qualityIssues: qualityChecksAsIssues(belowQualityThreshold),
	renderHint: "Repair the sets and regions and retry.",
});
