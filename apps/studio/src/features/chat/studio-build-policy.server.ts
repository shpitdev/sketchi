import { sequenceBuild } from "@sketchi/diagrams/families/sequence/build";
import {
	flowchartBuild,
	FLOWCHART_REQUEST_MAX_LENGTH,
	type BuildFlowchartResult,
	type BuildFlowchartToolInput,
} from "@sketchi/diagrams/families/flowchart/build";
import { resolveFlowchartReferences } from "@sketchi/diagrams/families/flowchart/document/references";
import "@tanstack/react-start/server-only";

import { normalizeIconSlug } from "@sketchi/diagrams/build";
import { type BuildIssue } from "@sketchi/diagrams/build/build-issue";
import { placeNodeLogos, type OfferedLogo } from "@sketchi/diagram-generation/offered-logos";
import { type Effect } from "effect";

import {
	groundOfferedLogos,
	makeStudioBuildToolExecutor,
	type StudioBuildTurn,
} from "./studio-build-tool.server";

export type StudioBuildFlowchartInput = BuildFlowchartToolInput;

function groundSpecIcons(
	input: StudioBuildFlowchartInput,
	logos: readonly OfferedLogo[],
): {
	readonly input: StudioBuildFlowchartInput;
	readonly issues: BuildIssue[];
} {
	const offered = new Set(logos.map((logo) => logo.slug));
	const fills = Boolean(input.spec.logos);
	const issues: BuildIssue[] = [];
	const bare = Object.entries(input.spec.nodes).flatMap(
		([id, node]): { id: string; label: string; icon?: { slug: string } }[] =>
			typeof node === "string"
				? [{ id, label: node }]
				: node.icon === undefined
					? [{ id, label: node.label }]
					: [],
	);
	const fromLabels = new Map(
		fills
			? placeNodeLogos(bare, logos).nodes.flatMap((node) =>
					node.icon ? [[node.id, node.icon.slug] as const] : [],
				)
			: [],
	);
	let changed = false;
	const nodes = Object.fromEntries(
		Object.entries(input.spec.nodes).map(([id, node]) => {
			const details = typeof node === "string" ? { label: node } : node;
			if (typeof details.icon !== "string") {
				if (!fills || details.icon === null) return [id, node];
				changed = true;
				return [id, { ...details, icon: fromLabels.get(id) ?? null }];
			}
			if (offered.has(normalizeIconSlug(details.icon))) return [id, node];
			changed = true;
			issues.push({
				code: "unknown_icon",
				severity: "warning",
				stage: "input",
				ref: { kind: "node", id, path: `nodes.${id}.icon` },
				message: `Icon "${details.icon}" on node "${id}" is not a technology the user named; the node renders without a logo.`,
				hint: "Only use logos from the NODE LOGOS list.",
			});
			const { icon: _icon, ...rest } = details;
			return [id, fills ? { ...rest, icon: null } : rest];
		}),
	);
	return changed
		? { input: { ...input, spec: { ...input.spec, nodes } }, issues }
		: { input, issues };
}

const REFUSES = /\b(?:not|never|no|without|avoid)\b|n['’]t\b/iu;

// Matches a few direct phrasings that name this step; the last one the user wrote decides.
function userRequestsDiamond(label: string, userMessages: string): boolean {
	const name = label
		.trim()
		.replace(/[\\^$.*+?()[\]{}|/]/gu, "\\$&")
		.replace(/\s+/gu, "\\s+");
	const step = `(?<![\\p{L}\\p{N}])["'“‘]?${name}(?![\\p{L}\\p{N}])["'”’]?(?:\\s+(?:step|node))?`;
	const diamond = "(?:(?:an?|the)\\s+(?:\\p{L}+\\s+){0,2}?)?(?:diamond|rhombus)\\b";
	const phrasings = new RegExp(
		[
			`\\b(?:make|draw|render|show|keep|leave|use|set|change|turn|convert|switch)\\s+(?:the\\s+)?${step}\\s+(?:(?:as|to|into)\\s+)?${diamond}`,
			`${step}\\s+(?:is|should|must)(?:\\s+not|n['’]t)?\\s+(?:be\\s+)?${diamond}`,
			`${step}\\s*[([]\\s*${diamond}`,
			`\\b(?:diamond|rhombus)\\s+(?:labell?ed|named|called|for)\\s+(?:the\\s+)?${step}`,
			`\\bdiamond-shaped\\s+${step}`,
		].join("|"),
		"giu",
	);
	const latest = userMessages
		.split(/[.,;!?\n]+/u)
		.flatMap((clause) =>
			[...clause.matchAll(phrasings)].map((match) =>
				clause.slice(0, match.index + match[0].length),
			),
		)
		.at(-1);
	return latest !== undefined && !REFUSES.test(latest);
}

function removeNonBranchingEntryDiamonds(
	input: StudioBuildFlowchartInput,
	userMessages: string,
): StudioBuildFlowchartInput {
	const ids = Object.keys(input.spec.nodes);
	const entered = new Set<string>();
	const exits = new Map<string, number>();
	const labeled = new Set<string>();
	for (const [from, to, label] of resolveFlowchartReferences(input.spec).document.edges) {
		const targets = [to].flat();
		for (const target of targets) entered.add(target);
		for (const source of [from].flat()) {
			exits.set(source, (exits.get(source) ?? 0) + targets.length);
			if (label?.trim()) labeled.add(source);
		}
	}
	const unentered = ids.filter((id) => !entered.has(id));
	const entries = new Set(unentered.length > 0 ? unentered : ids.slice(0, 1));
	const nodes = Object.fromEntries(
		Object.entries(input.spec.nodes).map(([id, node]) => {
			if (
				typeof node === "string" ||
				node.shape !== "diamond" ||
				!entries.has(id) ||
				exits.get(id) !== 1 ||
				labeled.has(id) ||
				node.label.trim().endsWith("?") ||
				userRequestsDiamond(node.label, userMessages)
			)
				return [id, node];
			const { shape: _shape, ...plain } = node;
			return [id, plain];
		}),
	);
	return { ...input, spec: { ...input.spec, nodes } };
}

const STUDIO_COVERAGE_HINT =
	"Call build_flowchart once more with the complete spec, fixing this, before you answer.";
const STUDIO_COVERAGE_FINAL_HINT =
	"No build is left this turn: answer with this diagram, and tell the user what it still misses.";

const missesRequest = (result: BuildFlowchartResult) =>
	result.ok && result.issues.some((issue) => issue.stage === "coverage");

const withCoverageHint =
	(hint: string) =>
	(result: BuildFlowchartResult): BuildFlowchartResult => ({
		...result,
		issues: result.issues.map((issue) => (issue.stage === "coverage" ? { ...issue, hint } : issue)),
	});

export function makeStudioFlowchartToolExecutor<E, R>(
	buildFlowchart: (input: unknown) => Effect.Effect<BuildFlowchartResult, E, R>,
	options: {
		readonly logos?: readonly OfferedLogo[];
		readonly request?: string;
		readonly userMessages?: string;
		readonly turn?: StudioBuildTurn;
	} = {},
) {
	const logos = options.logos ?? [];
	const userMessages = options.userMessages ?? "";
	const request = options.request?.trim().slice(0, FLOWCHART_REQUEST_MAX_LENGTH);
	return makeStudioBuildToolExecutor<StudioBuildFlowchartInput, BuildFlowchartResult, E, R>({
		decode: flowchartBuild.decode,
		build: (input) => buildFlowchart(request ? { ...(input as object), request } : input),
		rejected: (issue) => ({ ok: false, status: "quality_failed", issues: [issue] }),
		ground: (input) => groundSpecIcons(removeNonBranchingEntryDiamonds(input, userMessages), logos),
		reopen: {
			misses: missesRequest,
			open: withCoverageHint(STUDIO_COVERAGE_HINT),
			closed: withCoverageHint(STUDIO_COVERAGE_FINAL_HINT),
		},
		operation: "buildFlowchart",
		...(options.turn ? { turn: options.turn } : {}),
	});
}

export function makeStudioSequenceToolExecutor<E, R>(
	buildSequenceDiagram: (
		input: unknown,
	) => Effect.Effect<typeof sequenceBuild.contracts.result.Type, E, R>,
	options: { readonly logos?: readonly OfferedLogo[]; readonly turn?: StudioBuildTurn } = {},
) {
	const logos = options.logos ?? [];
	return makeStudioBuildToolExecutor<
		typeof sequenceBuild.contracts.toolInput.Type,
		typeof sequenceBuild.contracts.result.Type,
		E,
		R
	>({
		decode: sequenceBuild.decode,
		build: buildSequenceDiagram,
		rejected: (issue) => ({ ok: false, status: "quality_failed", issues: [issue] }),
		ground: (input) => {
			const grounded = groundOfferedLogos(input.spec.participants, logos, {
				noun: "participant",
				path: "participants",
			});
			return grounded.changed
				? {
						input: { ...input, spec: { ...input.spec, participants: grounded.elements } },
						issues: grounded.issues,
					}
				: { input, issues: grounded.issues };
		},
		operation: "buildSequenceDiagram",
		...(options.turn ? { turn: options.turn } : {}),
	});
}
