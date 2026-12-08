import { Array } from "effect";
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
	qualityChecksAsIssues,
	requestSchemaIssues,
	specPathIssues,
	toolSchemaWithoutStyle,
} from "../../build/family-build-steps";
import {
	GanttDocument,
	GanttDiagram,
	GanttValidationError,
	GanttValidationIssueCodeSchema,
	normalizeGantt,
	validateGanttDiagram,
	counts,
	ganttScheduleConflicts,
} from "./document";
import { renderGanttDiagram } from "./render";

const ganttContracts = familyBuildContracts({
	name: "gantt",
	document: GanttDocument,
	normalized: GanttDiagram,
	tool: toolSchemaWithoutStyle(GanttDocument),
	error: GanttValidationError,
	issueCodes: GanttValidationIssueCodeSchema,
	publishedIssues: PublishedBuildIssue,
	invalidStatus: "invalid_gantt",
});

function scheduleConflictWarnings(diagram: GanttDiagram) {
	return Array.map(ganttScheduleConflicts(diagram), (conflict) => ({
		code: "gantt_schedule_conflict" as const,
		severity: "warning" as const,
		stage: "input" as const,
		ref: { kind: "request" as const, path: `spec.${conflict.path}` },
		message: `Task "${conflict.task}" starts before "${conflict.dependsOn}" finishes on ${conflict.finishes}.`,
		hint: `Keep dates the prompt states; otherwise start "${conflict.task}" after ${conflict.finishes}.`,
	}));
}

export const ganttBuild = familyBuildPipeline(ganttContracts, {
	prepare: keepRequest,
	toDiagram: normalizeThenCheck(normalizeGantt, validateGanttDiagram),
	assess: fullMarks(counts),
	render: alwaysRenders(renderGanttDiagram),
	assessScene: keepQuality,
	warnings: scheduleConflictWarnings,
	inputIssues: requestSchemaIssues("gantt"),
	documentStatus: always("invalid_gantt"),
	documentIssues: specPathIssues,
	qualityIssues: qualityChecksAsIssues(belowQualityThreshold),
	renderHint: "Use fewer tasks or dependencies and retry buildGantt.",
});
