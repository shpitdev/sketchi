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
	TimelineDocument,
	TimelineDiagram,
	TimelineValidationError,
	TimelineValidationIssueCodeSchema,
	normalizeTimeline,
	validateTimelineDiagram,
	counts,
} from "./document";
import { renderTimelineDiagram } from "./render";

const timelineContracts = familyBuildContracts({
	name: "timeline",
	document: TimelineDocument,
	normalized: TimelineDiagram,
	tool: toolSchemaWithoutStyle(TimelineDocument),
	error: TimelineValidationError,
	issueCodes: TimelineValidationIssueCodeSchema,
	publishedIssues: PublishedBuildIssue,
	invalidStatus: "invalid_timeline",
});

export const timelineBuild = familyBuildPipeline(timelineContracts, {
	prepare: keepRequest,
	toDiagram: normalizeThenCheck(normalizeTimeline, validateTimelineDiagram),
	assess: fullMarks(counts),
	render: alwaysRenders(renderTimelineDiagram),
	assessScene: keepQuality,
	warnings: noWarnings,
	inputIssues: requestSchemaIssues("timeline"),
	documentStatus: always("invalid_timeline"),
	documentIssues: specPathIssues,
	qualityIssues: qualityChecksAsIssues(belowQualityThreshold),
	renderHint: "Split the chronology into smaller timelines and retry buildTimeline.",
});
