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
	OrgChartDocument,
	OrgChartDiagram,
	OrgChartValidationError,
	OrgChartValidationIssueCodeSchema,
	normalizeOrgChart,
	validateOrgChartDiagram,
	counts,
	resolveOrgChartShorthand,
} from "./document";
import { renderOrgChartDiagram } from "./render";

const orgChartContracts = familyBuildContracts({
	name: "org-chart",
	document: OrgChartDocument,
	normalized: OrgChartDiagram,
	tool: toolSchemaWithoutStyle(OrgChartDocument),
	error: OrgChartValidationError,
	issueCodes: OrgChartValidationIssueCodeSchema,
	publishedIssues: PublishedBuildIssue,
	invalidStatus: "invalid_org_chart",
});

export const orgChartBuild = familyBuildPipeline(orgChartContracts, {
	prepare: expandSpecShorthand(resolveOrgChartShorthand),
	toDiagram: normalizeThenCheck(normalizeOrgChart, validateOrgChartDiagram),
	assess: fullMarks(counts),
	render: alwaysRenders(renderOrgChartDiagram),
	assessScene: keepQuality,
	warnings: noWarnings,
	inputIssues: requestSchemaIssues("org-chart"),
	documentStatus: always("invalid_org_chart"),
	documentIssues: specPathIssues,
	qualityIssues: qualityChecksAsIssues(belowQualityThreshold),
	renderHint: "Shorten names or titles, or split the chart by division, and retry buildOrgChart.",
});
