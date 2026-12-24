import { sequenceBuild } from "@sketchi/diagrams/families/sequence/build";
import {
	type ErCardinality,
	type ErDiagram,
	type ErRelationship,
	erNameKey,
	normalizeEr,
	parseErEnd,
} from "@sketchi/diagrams/families/er/document";
import {
	flowchartBuild,
	FLOWCHART_REQUEST_MAX_LENGTH,
	type BuildFlowchartResult,
	type BuildFlowchartToolInput,
} from "@sketchi/diagrams/families/flowchart/build";
import { drawnAsRequested } from "@sketchi/diagrams/families/flowchart/coverage/requested-workflow";
import { type DiagramFamily } from "@sketchi/diagrams/family-registry";
import { normalizeFlowchartSpec } from "@sketchi/diagrams/families/flowchart/document/normalize-spec";
import { cleanToolString } from "@sketchi/diagrams/tool-text";
import "@tanstack/react-start/server-only";

import { normalizeIconSlug } from "@sketchi/diagrams/build";
import { type BuildIssue } from "@sketchi/diagrams/build/build-issue";
import { placeNodeLogos, type OfferedLogo } from "@sketchi/diagram-generation/offered-logos";
import { type Effect } from "effect";

import { isAsStated, statedRelationships } from "./stated-cardinalities.server";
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

const UNREQUESTED_DIAMOND = "unrequested_diamond";

function removeUnrequestedDiamonds(input: StudioBuildFlowchartInput): {
	readonly input: StudioBuildFlowchartInput;
	readonly issues: BuildIssue[];
} {
	const normalized = normalizeFlowchartSpec(input.spec);
	if (!normalized.ok) return { input, issues: [] };
	const { spec } = normalized;
	const ids = Object.keys(spec.nodes);
	const entered = new Set<string>();
	const exits = new Map<string, number>();
	const labeled = new Set<string>();
	for (const [from, to, label] of spec.edges) {
		const targets = [to].flat();
		for (const target of targets) entered.add(target);
		for (const source of [from].flat()) {
			exits.set(source, (exits.get(source) ?? 0) + targets.length);
			if (label) labeled.add(source);
		}
	}
	const unentered = ids.filter((id) => !entered.has(id));
	const entries = new Set(unentered.length > 0 ? unentered : ids.slice(0, 1));
	const sourcesDeclared = [...exits.keys()].every((id) => Object.hasOwn(spec.nodes, id));
	const isPlainEntry = (id: string, label: string) =>
		entries.has(id) && exits.get(id) === 1 && !labeled.has(id) && !label.endsWith("?");
	const isLastStep = (id: string) =>
		spec.depicts !== "components" && sourcesDeclared && entered.has(id) && !exits.has(id);
	const issues: BuildIssue[] = [];
	const nodes = Object.fromEntries(
		Object.entries(input.spec.nodes).map(([key, node]) => {
			const id = cleanToolString(key);
			if (
				typeof node === "string" ||
				node.shape !== "diamond" ||
				node.requestedShape !== undefined ||
				!(isPlainEntry(id, cleanToolString(node.label)) || isLastStep(id))
			)
				return [key, node];
			issues.push({
				code: UNREQUESTED_DIAMOND,
				severity: "info",
				stage: "input",
				ref: { kind: "node", id, path: `nodes.${id}.shape` },
				message: `"${id}" has ${exits.has(id) ? "one" : "no"} way out, so it is no decision and was not drawn as a diamond.`,
				hint: 'Set requestedShape: "diamond" on it if the user asked for one.',
			});
			const { shape: _shape, ...plain } = node;
			return [key, plain];
		}),
	);
	return { input: { ...input, spec: { ...input.spec, nodes } }, issues };
}

function groundFlowchart(input: StudioBuildFlowchartInput, logos: readonly OfferedLogo[]) {
	const shaped = removeUnrequestedDiamonds(input);
	const grounded = groundSpecIcons(shaped.input, logos);
	return { input: grounded.input, issues: [...shaped.issues, ...grounded.issues] };
}

interface RebuildHints {
	readonly coverage: string;
	readonly diamond: string;
}

const REBUILD_HINTS: RebuildHints = {
	coverage:
		"Call build_flowchart once more with the complete spec, fixing this, before you answer.",
	diamond:
		'Only if the user asked for this diamond, call build_flowchart once more with the complete spec and requestedShape: "diamond" on it. Otherwise answer now and do not mention it.',
};
const NO_REBUILD_HINTS: RebuildHints = {
	coverage:
		"No build is left this turn: answer with this diagram, and tell the user what it still misses.",
	diamond:
		"No build is left this turn: if the user asked for this diamond, tell them it was not drawn.",
};

const mayNeedRebuild = (result: BuildFlowchartResult) =>
	result.ok &&
	result.issues.some((issue) => issue.stage === "coverage" || issue.code === UNREQUESTED_DIAMOND);

const withRebuildHints =
	(hints: RebuildHints) =>
	(result: BuildFlowchartResult): BuildFlowchartResult => ({
		...result,
		issues: result.issues.map((issue) =>
			issue.stage === "coverage"
				? { ...issue, hint: hints.coverage }
				: issue.code === UNREQUESTED_DIAMOND
					? { ...issue, hint: hints.diamond }
					: issue,
		),
	});

export function makeStudioFlowchartToolExecutor<E, R>(
	buildFlowchart: (input: unknown) => Effect.Effect<BuildFlowchartResult, E, R>,
	options: {
		readonly logos?: readonly OfferedLogo[];
		readonly request?: string;
		readonly turn?: StudioBuildTurn;
	} = {},
) {
	const logos = options.logos ?? [];
	const request = options.request?.trim().slice(0, FLOWCHART_REQUEST_MAX_LENGTH);
	return makeStudioBuildToolExecutor<StudioBuildFlowchartInput, BuildFlowchartResult, E, R>({
		decode: flowchartBuild.decode,
		build: (input) => buildFlowchart(request ? { ...(input as object), request } : input),
		rejected: (issue) => ({ ok: false, status: "quality_failed", issues: [issue] }),
		ground: (input) =>
			groundFlowchart(
				{ ...input, spec: drawnAsRequested(options.turn?.requested, input.spec) },
				logos,
			),
		reopen: {
			misses: mayNeedRebuild,
			open: withRebuildHints(REBUILD_HINTS),
			closed: withRebuildHints(NO_REBUILD_HINTS),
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

type ErFamily = Extract<DiagramFamily, { readonly type: "er" }>;
type StudioBuildErInput = ErFamily["request"]["Type"];
type BuildErResult = ErFamily["contracts"]["output"]["Type"];

const isPlural = (cardinality: ErCardinality) =>
	cardinality !== "one" && cardinality !== "zero-or-one";

function foreignKeyEnd(
	diagram: ErDiagram,
	relationship: ErRelationship,
): "from" | "to" | undefined {
	const column = (end: string) => {
		const { entity: id, field: name } = parseErEnd(end);
		const entity = diagram.entities.find((candidate) => candidate.id === id);
		const field =
			name === undefined
				? undefined
				: entity?.fields.find((candidate) => erNameKey(candidate.name) === erNameKey(name));
		if (!entity || !field) return undefined;
		const solePrimaryKey =
			field.pk === true && entity.fields.filter((candidate) => candidate.pk).length === 1;
		return { foreign: field.fk === true, unique: field.unique === true || solePrimaryKey };
	};
	const [from, to] = [column(relationship.from), column(relationship.to)];
	if (!from || !to || from.foreign === to.foreign) return undefined;
	const [foreignKey, referenced] = from.foreign ? [from, to] : [to, from];
	if (foreignKey.unique || !referenced.unique) return undefined;
	return from.foreign ? "from" : "to";
}

function exchangeReversedCardinalities(
	input: StudioBuildErInput,
	stated: ReturnType<typeof statedRelationships>,
): {
	readonly input: StudioBuildErInput;
	readonly issues: BuildIssue[];
} {
	const diagram = normalizeEr(input.spec);
	const exchanged: string[] = [];
	const relationships = input.spec.relationships.map((authored, index) => {
		const relationship = diagram.relationships[index];
		const holder = relationship && foreignKeyEnd(diagram, relationship);
		if (!holder) return authored;
		const { from, to, fromCardinality, toCardinality } = relationship;
		const [foreignKey, atForeignKey, atReferenced] =
			holder === "from"
				? [from, fromCardinality, toCardinality]
				: [to, toCardinality, fromCardinality];
		// A foreign key refers to at most one row, so only an exchange can make this pair true.
		if (isPlural(atForeignKey) || !isPlural(atReferenced)) return authored;
		if (isAsStated(stated, relationship)) return authored;
		exchanged.push(foreignKey);
		return { ...authored, fromCardinality: toCardinality, toCardinality: fromCardinality };
	});
	if (exchanged.length === 0) return { input, issues: [] };
	return {
		input: { ...input, spec: { ...input.spec, relationships } },
		issues: [
			{
				code: "reference_resolved",
				severity: "info",
				stage: "input",
				ref: { kind: "request", path: "spec.relationships" },
				message: `A foreign key refers to at most one row, so fromCardinality and toCardinality were exchanged for ${exchanged.join(", ")}.`,
				hint: "fromCardinality describes the from end and toCardinality the to end.",
			},
		],
	};
}

export function makeStudioErToolExecutor<E, R>(
	family: ErFamily,
	buildErDiagram: (input: unknown) => Effect.Effect<BuildErResult, E, R>,
	options: { readonly turn?: StudioBuildTurn; readonly userMessages?: readonly string[] } = {},
) {
	const stated = statedRelationships(options.userMessages ?? []);
	return makeStudioBuildToolExecutor<StudioBuildErInput, BuildErResult, E, R>({
		decode: family.decode,
		build: buildErDiagram,
		rejected: (issue) => ({ ok: false, status: "quality_failed", issues: [issue] }),
		ground: (input) => exchangeReversedCardinalities(input, stated),
		operation: family.operation,
		...(options.turn ? { turn: options.turn } : {}),
	});
}
