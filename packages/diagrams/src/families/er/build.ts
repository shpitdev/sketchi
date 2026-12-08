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
	ErDocument,
	ErDiagram,
	ErValidationError,
	ErValidationIssueCodeSchema,
	normalizeEr,
	validateErDiagram,
	counts,
	resolveErShorthand,
} from "./document";
import { renderErDiagram } from "./render";

const erContracts = familyBuildContracts({
	name: "er",
	document: ErDocument,
	normalized: ErDiagram,
	tool: toolSchemaWithoutStyle(ErDocument),
	error: ErValidationError,
	issueCodes: ErValidationIssueCodeSchema,
	publishedIssues: PublishedBuildIssue,
	invalidStatus: "invalid_er_diagram",
});

export const erBuild = familyBuildPipeline(erContracts, {
	prepare: expandSpecShorthand(resolveErShorthand),
	toDiagram: normalizeThenCheck(normalizeEr, validateErDiagram),
	assess: fullMarks(counts),
	render: alwaysRenders(renderErDiagram),
	assessScene: keepQuality,
	warnings: noWarnings,
	inputIssues: requestSchemaIssues("er"),
	documentStatus: always("invalid_er_diagram"),
	documentIssues: specPathIssues,
	qualityIssues: qualityChecksAsIssues(belowQualityThreshold),
	renderHint: "Shorten entity or field names, or split the schema, and retry buildErDiagram.",
});
