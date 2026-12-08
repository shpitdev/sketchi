import type { CanvasSpec } from "@sketchi/drawing";
import { Array, Effect, Schema } from "effect";
import { PublishedBuildIssue } from "../../build/build-issue";
import { familyBuildContracts } from "../../build/family-build-contracts";
import { familyBuildPipeline } from "../../build/family-build-pipeline";
import {
	always,
	alwaysRenders,
	belowQualityThreshold,
	encodedAuthoredSpec,
	fullMarks,
	keepQuality,
	keepRequest,
	noWarnings,
	qualityChecksAsIssues,
	requestSchemaIssues,
	specPathIssues,
	toolSchemaWithoutStyle,
} from "../../build/family-build-steps";
import { BuildIconSource, resolveNodeIcons, embedSceneIcons } from "../../icons/node-logos";
import {
	SequenceDocument,
	SequenceDiagram,
	SequenceValidationError,
	SequenceValidationIssueCodeSchema,
	normalizeSequence,
	validateSequenceDiagram,
	counts,
} from "./document";
import { renderSequenceDiagram } from "./render";

const sequenceContracts = familyBuildContracts({
	name: "sequence",
	document: SequenceDocument,
	normalized: SequenceDiagram,
	tool: toolSchemaWithoutStyle(SequenceDocument),
	error: SequenceValidationError,
	issueCodes: SequenceValidationIssueCodeSchema,
	publishedIssues: PublishedBuildIssue,
	invalidStatus: "invalid_sequence",
});

const resolveSequenceIcons = Effect.fn("sequence.resolveIcons")(function* (
	document: SequenceDocument,
	documentSchema: Schema.Codec<SequenceDocument, unknown>,
) {
	const source = yield* BuildIconSource;
	const catalog = yield* source.catalog(document);
	const normalized = normalizeSequence(document);
	// Keep recipes through catalog resolution; the drawn document records only resolved slugs.
	const authored = Array.map(normalized.participants, (participant, index) => ({
		...participant,
		...(document.participants[index]?.icon ? { icon: document.participants[index]?.icon } : {}),
	}));
	const resolved = resolveNodeIcons(
		authored,
		catalog,
		{ noun: "participant", path: "participants" },
		{ fillNamedLogos: source.fillNamedLogos },
	);
	const normalizedSpec: SequenceDiagram = {
		...normalized,
		participants: Array.map(resolved.nodes, ({ icon, ...participant }) =>
			icon?.slug ? { ...participant, icon: { slug: icon.slug } } : participant,
		),
	};
	return {
		normalizedSpec,
		checked: validateSequenceDiagram(normalizedSpec),
		issues: resolved.issues,
		embedIcons: (scene: CanvasSpec) => embedSceneIcons(scene, catalog),
		storedSpec: encodedAuthoredSpec(documentSchema, document),
	};
});

export const sequenceBuild = familyBuildPipeline(sequenceContracts, {
	prepare: keepRequest,
	toDiagram: resolveSequenceIcons,
	assess: fullMarks(counts),
	render: alwaysRenders(renderSequenceDiagram),
	assessScene: keepQuality,
	warnings: noWarnings,
	inputIssues: requestSchemaIssues("sequence"),
	documentStatus: always("invalid_sequence"),
	documentIssues: specPathIssues,
	qualityIssues: qualityChecksAsIssues(belowQualityThreshold),
	renderHint:
		"Reduce participant label lines, participants, or messages and retry buildSequenceDiagram.",
});
