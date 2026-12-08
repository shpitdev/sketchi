import { PublishedBuildIssue } from "../../build/build-issue";
import { familyBuildContracts } from "../../build/family-build-contracts";
import { familyBuildPipeline } from "../../build/family-build-pipeline";
import {
	always,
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
	ClassDocument,
	ClassDiagram,
	ClassValidationIssueCodeSchema,
} from "./document/class-schemas";
import { ClassValidationError, validateClassDiagram } from "./document/validation";
import { normalizeClass } from "./document/normalize";
import { resolveClassShorthand } from "./document/resolve-shorthand";
import { counts } from "./document/diagram-counts";
import { renderClassDiagram } from "./render";

const classContracts = familyBuildContracts({
	name: "class",
	document: ClassDocument,
	normalized: ClassDiagram,
	tool: toolSchemaWithoutStyle(ClassDocument),
	error: ClassValidationError,
	issueCodes: ClassValidationIssueCodeSchema,
	publishedIssues: PublishedBuildIssue,
	invalidStatus: "invalid_class_diagram",
});

export const classBuild = familyBuildPipeline(classContracts, {
	prepare: expandSpecShorthand(resolveClassShorthand),
	toDiagram: normalizeThenCheck(normalizeClass, validateClassDiagram),
	assess: fullMarks(counts),
	render: renderClassDiagram,
	assessScene: keepQuality,
	warnings: noWarnings,
	inputIssues: requestSchemaIssues("class"),
	documentStatus: always("invalid_class_diagram"),
	documentIssues: specPathIssues,
	qualityIssues: qualityChecksAsIssues(belowQualityThreshold),
	renderHint: "Shorten class or member names, or split the model, and retry buildClassDiagram.",
});
