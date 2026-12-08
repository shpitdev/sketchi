import { PublishedBuildIssue } from "../../build/build-issue";
import { familyBuildContracts } from "../../build/family-build-contracts";
import { familyBuildPipeline } from "../../build/family-build-pipeline";
import {
	always,
	alwaysRenders,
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
	ChartDocument,
	ChartDiagram,
	ChartValidationError,
	ChartValidationIssueCodeSchema,
	normalizeChart,
	validateChartDiagram,
	counts,
} from "./document";
import { renderChartDiagram } from "./render/render-chart";

const chartContracts = familyBuildContracts({
	name: "chart",
	document: ChartDocument,
	normalized: ChartDiagram,
	tool: toolSchemaWithoutStyle(ChartDocument),
	error: ChartValidationError,
	issueCodes: ChartValidationIssueCodeSchema,
	publishedIssues: PublishedBuildIssue,
	invalidStatus: "invalid_chart",
});

export const chartBuild = familyBuildPipeline(chartContracts, {
	prepare: keepRequest,
	toDiagram: normalizeThenCheck(normalizeChart, validateChartDiagram),
	assess: fullMarks(counts),
	render: alwaysRenders(renderChartDiagram),
	assessScene: keepQuality,
	warnings: noWarnings,
	inputIssues: requestSchemaIssues("chart"),
	documentStatus: always("invalid_chart"),
	documentIssues: specPathIssues,
	qualityIssues: qualityChecksAsIssues(belowQualityThreshold),
	renderHint: "Use fewer categories or series and retry buildChart.",
});
