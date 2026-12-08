import { PublishedBuildIssue } from "../../build/build-issue";
import { familyBuildContracts } from "../../build/family-build-contracts";
import { familyBuildPipeline } from "../../build/family-build-pipeline";
import {
	always,
	alwaysRenders,
	expandSpecShorthand,
	fullMarks,
	noWarnings,
	normalizeThenCheck,
	qualityChecksAsIssues,
	requestSchemaIssues,
	specPathIssues,
	toolSchemaWithoutStyle,
} from "../../build/family-build-steps";
import { type QualityReport } from "../../build/quality-report";
import { type CanvasSpec } from "@sketchi/drawing";
import {
	SankeyDocument,
	SankeyDiagram,
	SankeyValidationError,
	SankeyValidationIssueCodeSchema,
	normalizeSankey,
	resolveSankeyShorthand,
	validateSankeyDiagram,
	counts,
} from "./document";
import { renderSankeyDiagram } from "./render";
import { sankeyLayoutIssues } from "./readout";

const sankeyContracts = familyBuildContracts({
	name: "sankey",
	document: SankeyDocument,
	normalized: SankeyDiagram,
	tool: toolSchemaWithoutStyle(SankeyDocument),
	error: SankeyValidationError,
	issueCodes: SankeyValidationIssueCodeSchema,
	publishedIssues: PublishedBuildIssue,
	invalidStatus: "invalid_sankey",
});

function failOverlappingLayout(
	diagram: SankeyDiagram,
	scene: CanvasSpec,
	quality: QualityReport,
): QualityReport {
	const issues = sankeyLayoutIssues(scene);
	if (issues.length === 0) return quality;
	return {
		...quality,
		accepted: false,
		score: 0,
		checks: [
			{
				code: "sankey_layout",
				passed: false,
				severity: "error",
				message: `${issues.length} labels, values or leaders would overlap another label or cover another flow, so the diagram would not read.`,
				refs: [{ kind: "diagram", id: diagram.id }],
			},
		],
	};
}

export const sankeyBuild = familyBuildPipeline(sankeyContracts, {
	prepare: expandSpecShorthand(resolveSankeyShorthand),
	toDiagram: normalizeThenCheck(normalizeSankey, validateSankeyDiagram),
	assess: fullMarks(counts),
	render: alwaysRenders(renderSankeyDiagram),
	assessScene: failOverlappingLayout,
	warnings: noWarnings,
	inputIssues: requestSchemaIssues("sankey"),
	documentStatus: always("invalid_sankey"),
	documentIssues: specPathIssues,
	qualityIssues: qualityChecksAsIssues({
		code: "quality_below_threshold",
		hint: "Shorten node and link labels or leave link labels out, or split the flows into smaller diagrams, then call buildSankey again.",
	}),
	renderHint: "Shorten labels, or split the flows into smaller diagrams, and retry buildSankey.",
});
