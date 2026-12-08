import { String as Str, Array as Arr, Result } from "effect";
import { SKETCHI_DIAGRAM_STYLE } from "@sketchi/drawing";
import { PublishedBuildIssue } from "../../build/build-issue";
import { familyBuildContracts } from "../../build/family-build-contracts";
import { familyBuildPipeline } from "../../build/family-build-pipeline";
import {
	always,
	alwaysRenders,
	keepQuality,
	noWarnings,
	normalizeThenCheck,
	qualityChecksAsIssues,
	requestSchemaIssues,
	toolSchemaWithoutStyle,
} from "../../build/family-build-steps";
import { type BuildIssue } from "../../build/build-issue";
import { type QualityReport } from "../../build/quality-report";
import {
	Mindmap,
	counts,
	MindmapDocument,
	MindmapInputError,
	checkMindmapSize,
	checkMindmapRoot,
	normalizeMindmap,
	type MindmapTopic,
} from "./document";
import { renderMindmap } from "./layout";

const mindmapContracts = familyBuildContracts({
	name: "mindmap",
	document: MindmapDocument,
	normalized: Mindmap,
	tool: toolSchemaWithoutStyle(MindmapDocument),
	error: MindmapInputError,
	issueCodes: MindmapInputError.fields.code,
	publishedIssues: PublishedBuildIssue,
	invalidStatus: "invalid_mindmap",
});

function checkSizeBeforeDecoding(input: unknown) {
	const spec =
		typeof input === "object" && input !== null && "spec" in input ? input.spec : undefined;
	const root = typeof spec === "object" && spec !== null && "root" in spec ? spec.root : undefined;
	return Result.map(checkMindmapSize(root), () => input);
}

export function normalizeStyledMindmap(document: MindmapDocument): Mindmap {
	return normalizeMindmap({ ...document, style: SKETCHI_DIAGRAM_STYLE });
}

export function checkMindmapHasBranches(diagram: Mindmap) {
	return Result.map(checkMindmapRoot(diagram.root), () => diagram);
}

function penalizeGenericTopics(diagram: Mindmap, threshold: number): QualityReport {
	const generic: {
		id: string;
		label: string;
	}[] = [];
	const visit = (topic: MindmapTopic, path: readonly number[]) => {
		if (/^(topic|branch|item|mindmap)$/i.test(Str.trim(topic.label)))
			generic.push({ id: `topic-${Arr.join(Arr.map(path, String), "-")}`, label: topic.label });
		Arr.forEach(topic.children ?? [], (child, index) => visit(child, [...path, index]));
	};
	visit(diagram.root, [0]);
	const score = Math.max(0, 10 - generic.length * 2);
	return {
		accepted: score >= threshold,
		score,
		threshold,
		summary: counts(diagram),
		checks: Arr.map(generic, (node) => ({
			code: "generic_label",
			passed: false,
			severity: "warning",
			message: `Topic "${node.label}" is too generic.`,
			refs: [{ kind: "node", id: node.id }],
		})),
	};
}

function mindmapIssues(error: MindmapInputError): BuildIssue[] {
	return [
		{
			code: error.code,
			severity: "error",
			stage: "mindmap",
			message: error.message,
			hint: error.hint,
		},
	];
}

export const mindmapBuild = familyBuildPipeline(mindmapContracts, {
	prepare: checkSizeBeforeDecoding,
	toDiagram: normalizeThenCheck(normalizeStyledMindmap, checkMindmapHasBranches),
	assess: penalizeGenericTopics,
	render: alwaysRenders(renderMindmap),
	assessScene: keepQuality,
	warnings: noWarnings,
	inputIssues: requestSchemaIssues("mindmap"),
	documentStatus: always("invalid_mindmap"),
	documentIssues: mindmapIssues,
	qualityIssues: qualityChecksAsIssues({
		code: "generic_label",
		hint: "Use specific topic labels from the request.",
	}),
	renderHint: "Simplify the hierarchy or retry with a smaller mindmap.",
});
