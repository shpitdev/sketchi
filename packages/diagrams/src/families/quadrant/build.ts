import { PublishedBuildIssue } from "../../build/build-issue";
import { familyBuildContracts } from "../../build/family-build-contracts";
import { familyBuildPipeline } from "../../build/family-build-pipeline";
import {
	always,
	belowQualityThreshold,
	fullMarks,
	keepQuality,
	keepRequest,
	normalizeThenCheck,
	noWarnings,
	qualityChecksAsIssues,
	requestSchemaIssues,
	specPathIssues,
	toolSchemaWithoutStyle,
} from "../../build/family-build-steps";
import {
	QuadrantDocument,
	QuadrantDiagram,
	QuadrantValidationError,
	QuadrantValidationIssueCodeSchema,
	normalizeQuadrant,
	validateQuadrantDiagram,
	counts,
} from "./document";
import { renderQuadrantDiagram } from "./render";

const quadrantContracts = familyBuildContracts({
	name: "quadrant",
	document: QuadrantDocument,
	normalized: QuadrantDiagram,
	tool: toolSchemaWithoutStyle(QuadrantDocument),
	error: QuadrantValidationError,
	issueCodes: QuadrantValidationIssueCodeSchema,
	publishedIssues: PublishedBuildIssue,
	invalidStatus: "invalid_quadrant_chart",
});

export const quadrantBuild = familyBuildPipeline(quadrantContracts, {
	prepare: keepRequest,
	toDiagram: normalizeThenCheck(normalizeQuadrant, validateQuadrantDiagram),
	assess: fullMarks(counts),
	render: renderQuadrantDiagram,
	assessScene: keepQuality,
	warnings: noWarnings,
	inputIssues: requestSchemaIssues("quadrant"),
	documentStatus: always("invalid_quadrant_chart"),
	documentIssues: specPathIssues,
	qualityIssues: qualityChecksAsIssues(belowQualityThreshold),
	renderHint: "Use fewer points or shorter labels and retry buildQuadrantChart.",
});
