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
	JourneyDocument,
	JourneyDiagram,
	JourneyValidationError,
	JourneyValidationIssueCodeSchema,
	normalizeJourney,
	validateJourneyDiagram,
	counts,
	resolveJourneyShorthand,
} from "./document";
import { renderJourneyDiagram } from "./render";

const journeyContracts = familyBuildContracts({
	name: "journey",
	document: JourneyDocument,
	normalized: JourneyDiagram,
	tool: toolSchemaWithoutStyle(JourneyDocument),
	error: JourneyValidationError,
	issueCodes: JourneyValidationIssueCodeSchema,
	publishedIssues: PublishedBuildIssue,
	invalidStatus: "invalid_journey",
});

export const journeyBuild = familyBuildPipeline(journeyContracts, {
	prepare: expandSpecShorthand(resolveJourneyShorthand),
	toDiagram: normalizeThenCheck(normalizeJourney, validateJourneyDiagram),
	assess: fullMarks(counts),
	render: alwaysRenders(renderJourneyDiagram),
	assessScene: keepQuality,
	warnings: noWarnings,
	inputIssues: requestSchemaIssues("journey"),
	documentStatus: always("invalid_journey"),
	documentIssues: specPathIssues,
	qualityIssues: qualityChecksAsIssues(belowQualityThreshold),
	renderHint: "Shorten step labels or notes, or split the journey, and retry buildJourneyMap.",
});
