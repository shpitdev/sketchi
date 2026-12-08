import { type CanvasSpec } from "@sketchi/drawing";
import { PublishedBuildIssue } from "../../build/build-issue";
import { familyBuildContracts } from "../../build/family-build-contracts";
import { familyBuildPipeline } from "../../build/family-build-pipeline";
import {
	always,
	alwaysRenders,
	belowQualityThreshold,
	fullMarks,
	keepQuality,
	noWarnings,
	normalizeThenCheck,
	qualityChecksAsIssues,
	requestSchemaIssues,
	specPathIssues,
	toolSchemaWithoutStyle,
} from "../../build/family-build-steps";
import {
	WireframeDocument,
	WireframeDiagram,
	WireframeValidationIssueCodeSchema,
} from "./document/wireframe-schemas";
import { WireframeValidationError, validateWireframeDiagram } from "./document/validation";
import { prepareWireframe } from "./document/resolve-shorthand";
import { normalizeWireframe } from "./document/normalize";
import { counts } from "./document/diagram-counts";
import { renderWireframeDiagram } from "./render/render-wireframe";

const wireframeContracts = familyBuildContracts({
	name: "wireframe",
	document: WireframeDocument,
	normalized: WireframeDiagram,
	tool: toolSchemaWithoutStyle(WireframeDocument),
	error: WireframeValidationError,
	issueCodes: WireframeValidationIssueCodeSchema,
	publishedIssues: PublishedBuildIssue,
	invalidStatus: "invalid_wireframe",
});

export function wireframeScene(diagram: WireframeDiagram): CanvasSpec {
	return renderWireframeDiagram(diagram).scene;
}

export const wireframeBuild = familyBuildPipeline(wireframeContracts, {
	prepare: prepareWireframe,
	toDiagram: normalizeThenCheck(normalizeWireframe, validateWireframeDiagram),
	assess: fullMarks(counts),
	render: alwaysRenders(wireframeScene),
	assessScene: keepQuality,
	warnings: noWarnings,
	inputIssues: requestSchemaIssues("wireframe"),
	documentStatus: always("invalid_wireframe"),
	documentIssues: specPathIssues,
	qualityIssues: qualityChecksAsIssues(belowQualityThreshold),
	renderHint:
		"Shorten long texts, or split the screens into separate wireframes, and retry buildWireframe.",
});
