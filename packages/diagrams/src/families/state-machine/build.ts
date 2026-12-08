import { Array } from "effect";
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
	qualityChecksAsIssues,
	requestSchemaIssues,
	specPathIssues,
	toolSchemaWithoutStyle,
} from "../../build/family-build-steps";
import { type CanvasSpec } from "@sketchi/drawing";
import {
	StateMachineDocument,
	StateMachineDiagram,
	StateMachineValidationError,
	StateMachineValidationIssueCodeSchema,
	normalizeStateMachine,
	validateStateMachineDiagram,
	getStateMachineDefaultWarnings,
	splitContinuingFinalStates,
	counts,
} from "./document";
import { renderStateMachineDiagram } from "./render";

const stateMachineContracts = familyBuildContracts({
	name: "state-machine",
	document: StateMachineDocument,
	normalized: StateMachineDiagram,
	tool: toolSchemaWithoutStyle(StateMachineDocument),
	error: StateMachineValidationError,
	issueCodes: StateMachineValidationIssueCodeSchema,
	publishedIssues: PublishedBuildIssue,
	invalidStatus: "invalid_state_machine",
});

function defaultedStateWarnings(
	diagram: StateMachineDiagram,
	_request: string | undefined,
	_scene: CanvasSpec,
	authored: StateMachineDocument,
) {
	return Array.map(getStateMachineDefaultWarnings(diagram, authored), ({ path, ...entry }) => ({
		...entry,
		stage: "input" as const,
		ref: { kind: "request" as const, path: `spec.${path}` },
	}));
}

export const stateMachineBuild = familyBuildPipeline(stateMachineContracts, {
	prepare: expandSpecShorthand(splitContinuingFinalStates),
	toDiagram: normalizeThenCheck(normalizeStateMachine, validateStateMachineDiagram),
	assess: fullMarks(counts),
	render: alwaysRenders(renderStateMachineDiagram),
	assessScene: keepQuality,
	warnings: defaultedStateWarnings,
	inputIssues: requestSchemaIssues("state-machine"),
	documentStatus: always("invalid_state_machine"),
	documentIssues: specPathIssues,
	qualityIssues: qualityChecksAsIssues(belowQualityThreshold),
	renderHint: "Shorten state labels or split the machine and retry buildStateMachine.",
});
