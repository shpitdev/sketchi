import { sequenceBuild } from "@sketchi/diagrams/families/sequence/build";
import {
	type ErDiagram,
	type ErEntity,
	type ErRelationship,
	erEntityName,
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

import { type BuildRejection, normalizeIconSlug } from "@sketchi/diagrams/build";
import { type BuildIssue } from "@sketchi/diagrams/build/build-issue";
import {
	logoNamedInLabel,
	placeNodeLogos,
	type OfferedLogo,
} from "@sketchi/diagram-generation/offered-logos";
import { Array as Arr, Predicate, Record, type Effect } from "effect";

import { logosWithSlugs } from "../build/icon-catalog.server";
import { correctFieldTypes } from "./er-field-types.server";
import { CORRECTED_KEY_PATH, DRAWN_MARKS, rowCount } from "./er-reply.server";
import {
	isPlural,
	isUniqueColumn,
	keyNullability,
	relationshipsToTurn,
	statedCardinalities,
	statedKeys,
} from "./sentence-cardinalities.server";
import { isAsStated, statedRelationships } from "./stated-cardinalities.server";
import {
	groundOfferedLogos,
	makeStudioBuildToolExecutor,
	type StudioBuildTurn,
} from "./studio-build-tool.server";
import { UNREQUESTED_DIAMOND } from "./studio-model-result";
import { trustedLabelLogo } from "./trusted-label-logos.server";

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
	const nodes = Object.fromEntries(
		Object.entries(input.spec.nodes).map(([id, node]) => {
			const details = typeof node === "string" ? { label: node } : node;
			const { icon, ...plain } = details;
			if (icon === null || (typeof icon !== "string" && !fills)) return [id, node];
			const { trusted, byItself } = fills
				? trustedLabelLogo(plain.label, logos)
				: { trusted: undefined, byItself: undefined };
			const withLogo = (slug: string | undefined) => [
				id,
				slug === byItself ? plain : { ...plain, icon: slug ?? null },
			];
			if (typeof icon !== "string") {
				const bare: { id: string; label: string; icon?: { slug: string } } = {
					id,
					label: plain.label,
				};
				return withLogo(trusted ?? placeNodeLogos([bare], logos).nodes[0]?.icon?.slug);
			}
			const slug = normalizeIconSlug(icon).replaceAll(" ", "-");
			const [known] = logosWithSlugs([slug]);
			if (slug !== trusted && known && logoNamedInLabel(plain.label, known)) return [id, node];
			if (trusted) return withLogo(trusted);
			if (offered.has(slug)) return [id, node];
			issues.push({
				code: "unknown_icon",
				severity: "warning",
				stage: "input",
				ref: { kind: "node", id, path: `nodes.${id}.icon` },
				message: `Icon "${icon}" on node "${id}" is no technology its label or the user names; the node renders without a logo.`,
				hint: "Name the technology in the label, or leave icon out.",
			});
			return withLogo(undefined);
		}),
	);
	return { input: { ...input, spec: { ...input.spec, nodes } }, issues };
}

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

/** Azure calls its VPC a VNet, and the model names that kind whatever the prompt lists. */
function vnetsAsVpcs(value: unknown): unknown {
	if (Array.isArray(value)) return Arr.map(value, vnetsAsVpcs);
	if (!Predicate.isObject(value)) return value;
	return Record.map(value, (field, key) =>
		key === "kind" && field === "vnet" ? "vpc" : vnetsAsVpcs(field),
	);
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
		"Call build_flowchart once more with the complete spec under the same title, fixing this, before you answer. If it belongs in another diagram the user asked for, draw that one instead.",
	diamond:
		'Only if the user asked for this diamond, call build_flowchart once more with the complete spec and requestedShape: "diamond" on it. Otherwise answer now and do not mention it.',
};
const REEDIT_HINTS: RebuildHints = {
	coverage: "Call edit_flowchart once more, adding only this, before you answer.",
	diamond:
		'Only if the user asked for this diamond, call edit_flowchart once more to set requestedShape: "diamond" on it. Otherwise answer now and do not mention it.',
};
const NO_REBUILD_HINTS: RebuildHints = {
	coverage:
		"No build is left this turn: answer now, and tell the user what is still missing, unless another diagram you drew shows it.",
	diamond:
		"No build is left this turn: if the user asked for this diamond, tell them it was not drawn.",
};

/** Whether an accepted flowchart still wants another call, so its reply is not due yet. */
export const wantsRebuild = (issues: readonly BuildIssue[]): boolean =>
	issues.some(({ hint }) => hint === REBUILD_HINTS.coverage || hint === REEDIT_HINTS.coverage);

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
		/** Reads a call that names only changes. A call with the complete spec needs none. */
		readonly decodeEdit?: (
			input: unknown,
		) => Effect.Effect<StudioBuildFlowchartInput, BuildRejection<BuildFlowchartResult>>;
	} = {},
) {
	const logos = options.logos ?? [];
	const request = options.request?.trim().slice(0, FLOWCHART_REQUEST_MAX_LENGTH);
	const decode = options.decodeEdit ?? flowchartBuild.decode;
	return makeStudioBuildToolExecutor<StudioBuildFlowchartInput, BuildFlowchartResult, E, R>({
		decode: (input) => decode(vnetsAsVpcs(input)),
		build: (input) => buildFlowchart(request ? { ...(input as object), request } : input),
		rejected: (issue) => ({ ok: false, status: "quality_failed", issues: [issue] }),
		ground: (input) =>
			groundFlowchart(
				{ ...input, spec: drawnAsRequested(options.turn?.requested, input.spec) },
				logos,
			),
		reopen: {
			misses: mayNeedRebuild,
			open: withRebuildHints(options.decodeEdit ? REEDIT_HINTS : REBUILD_HINTS),
			closed: withRebuildHints(NO_REBUILD_HINTS),
		},
		operation: "buildFlowchart",
		editsSaved: options.decodeEdit !== undefined,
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
		return { foreign: field.fk === true, unique: isUniqueColumn(entity, field) };
	};
	const [from, to] = [column(relationship.from), column(relationship.to)];
	if (!from || !to || from.foreign === to.foreign) return undefined;
	const [foreignKey, referenced] = from.foreign ? [from, to] : [to, from];
	if (foreignKey.unique || !referenced.unique) return undefined;
	return from.foreign ? "from" : "to";
}

function keysReverseCardinalities(diagram: ErDiagram, relationship: ErRelationship): boolean {
	const holder = foreignKeyEnd(diagram, relationship);
	if (!holder) return false;
	const { fromCardinality, toCardinality } = relationship;
	const [atForeignKey, atReferenced] =
		holder === "from" ? [fromCardinality, toCardinality] : [toCardinality, fromCardinality];
	// A foreign key refers to at most one row, so only an exchange can make this pair true.
	return !isPlural(atForeignKey) && isPlural(atReferenced);
}

function drawnEnds(diagram: ErDiagram, relationship: ErRelationship): string {
	const { from, to, fromCardinality, toCardinality } = relationship;
	const nameAt = (end: string) => {
		const { entity: id } = parseErEnd(end);
		const entity = diagram.entities.find((candidate) => candidate.id === id);
		return entity ? erEntityName(entity) : id;
	};
	return `${from} ${fromCardinality} (${DRAWN_MARKS[fromCardinality]}), ${to} ${toCardinality} (${DRAWN_MARKS[toCardinality]}), so each ${nameAt(from)} has ${rowCount(toCardinality)} ${nameAt(to)}, each ${nameAt(to)} has ${rowCount(fromCardinality)} ${nameAt(from)}`;
}

/**
 * Removes a primary key mark from a column the user made a foreign key, when they named another
 * column as that table's primary key.
 */
export function removeExtraPrimaryKeys(
	spec: StudioBuildErInput["spec"],
	userMessages: readonly string[],
): { readonly spec: StudioBuildErInput["spec"]; readonly issues: BuildIssue[] } {
	const diagram = normalizeEr(spec);
	const hasSeveral = ({ fields }: ErEntity) =>
		fields.filter(({ pk }) => pk).length > 1 && fields.some(({ pk, fk }) => pk && fk);
	if (!diagram.entities.some(hasSeveral)) return { spec, issues: [] };
	const stated = statedKeys(userMessages, diagram);
	const issues: BuildIssue[] = [];
	const entities = spec.entities.map((authored, index) => {
		const entity = diagram.entities[index];
		if (!entity || !hasSeveral(entity)) return authored;
		const keys = stated.filter((key) => key.entity === entity);
		const primary = entity.fields.find(
			(field) => field.pk && keys.some((key) => key.field === field && key.primary),
		);
		if (!primary) return authored;
		const fields = authored.fields.map((authoredField, position) => {
			const field = entity.fields[position];
			const said = keys.filter((key) => key.field === field);
			const isExtra =
				field?.pk &&
				field.fk &&
				said.some((key) => key.foreign) &&
				!said.some((key) => key.primary);
			if (!isExtra) return authoredField;
			const { pk: _pk, ...rest } = field;
			issues.push({
				code: "reference_resolved",
				severity: "info",
				stage: "input",
				ref: { kind: "request", path: CORRECTED_KEY_PATH },
				message: `${erEntityName(entity)}.${field.name} is a foreign key, not part of the primary key, which is ${erEntityName(entity)}.${primary.name}.`,
				hint: "Your call marked it as a primary key against the user's words. Go by the saved field.",
			});
			return rest;
		});
		return { ...authored, fields };
	});
	return issues.length > 0 ? { spec: { ...spec, entities }, issues } : { spec, issues };
}

/** Makes a foreign key nullable, or required in a later turn, where the call missed that request. */
function withStatedNullability(
	spec: StudioBuildErInput["spec"],
	userMessages: readonly string[],
): { readonly spec: StudioBuildErInput["spec"]; readonly issues: BuildIssue[] } {
	const diagram = normalizeEr(spec);
	const nullability = keyNullability(userMessages, diagram);
	const corrected: string[] = [];
	const entities = spec.entities.map((authored, index) => {
		const entity = diagram.entities[index];
		if (!entity) return authored;
		const fields = authored.fields.map((authoredField, position) => {
			const field = entity.fields[position];
			const { nullable: stated, since = 0 } = (field && nullability.get(field)) ?? {};
			// A first request that calls a key required may still count zero or one.
			const isOpen = stated === undefined || (!stated && since === 0);
			if (!field || isOpen || stated === (field.nullable ?? false)) return authoredField;
			corrected.push(
				`${erEntityName(entity)}.${field.name} is ${stated ? "nullable" : "required"}`,
			);
			const { nullable: _nullable, ...required } = field;
			return stated ? { ...field, nullable: true } : required;
		});
		return { ...authored, fields };
	});
	return corrected.length === 0
		? { spec, issues: [] }
		: {
				spec: { ...spec, entities },
				issues: [
					{
						code: "reference_resolved",
						severity: "info",
						stage: "input",
						ref: { kind: "request", path: "spec.fields" },
						message: "Your call did not make a foreign key nullable or required as the user asked.",
						hint: `In the saved diagram ${corrected.join("; ")}.`,
					},
				],
			};
}

function correctCardinalities(
	input: StudioBuildErInput,
	userMessages: readonly string[],
	statedAsJson: ReturnType<typeof statedRelationships>,
): {
	readonly input: StudioBuildErInput;
	readonly issues: BuildIssue[];
} {
	const diagram = normalizeEr(input.spec);
	const statedFor = statedCardinalities(userMessages, diagram);
	const byKeys: string[] = [];
	const bySentences: string[] = [];
	const byDirection: string[] = [];
	const toTurn = relationshipsToTurn(userMessages, diagram);
	const relationships = input.spec.relationships.map((authored, index) => {
		const relationship = diagram.relationships[index];
		if (!relationship) return authored;
		const { fromCardinality, toCardinality } = relationship;
		const inDirection = (ends: Pick<ErRelationship, "fromCardinality" | "toCardinality">) =>
			toTurn.has(relationship)
				? {
						from: authored.to,
						to: authored.from,
						fromCardinality: ends.toCardinality,
						toCardinality: ends.fromCardinality,
					}
				: ends;
		const corrected = (
			ends: Pick<ErRelationship, "fromCardinality" | "toCardinality">,
			reasons: string[],
		) => {
			const turned = inDirection(ends);
			reasons.push(drawnEnds(diagram, { ...relationship, ...turned }));
			return { ...authored, ...turned };
		};
		const asSent = () =>
			toTurn.has(relationship) ? corrected(relationship, byDirection) : authored;
		const stated = statedFor(relationship);
		if (stated)
			return stated.fromCardinality === fromCardinality && stated.toCardinality === toCardinality
				? asSent()
				: corrected(stated, bySentences);
		if (!keysReverseCardinalities(diagram, relationship) || isAsStated(statedAsJson, relationship))
			return asSent();
		return corrected({ fromCardinality: toCardinality, toCardinality: fromCardinality }, byKeys);
	});
	const correction = (message: string, ends: readonly string[]): BuildIssue[] =>
		ends.length === 0
			? []
			: [
					{
						code: "reference_resolved",
						severity: "info",
						stage: "input",
						ref: { kind: "request", path: "spec.relationships" },
						message,
						hint: `Final ends: ${ends.join("; ")}. Go by these, not by your call.`,
					},
				];
	const issues = [
		...correction(
			"Your call had fromCardinality and toCardinality on each other's ends. A foreign key refers to at most one row, so they were exchanged.",
			byKeys,
		),
		...correction(
			"Your call had other cardinalities than the user last stated. They were set to what the user stated.",
			bySentences,
		),
		...correction(
			"Your call listed a relationship in the other direction than the user asked for. It was turned round, and each end kept its cardinality.",
			byDirection,
		),
	];
	return issues.length === 0
		? { input, issues }
		: { input: { ...input, spec: { ...input.spec, relationships } }, issues };
}

export function makeStudioErToolExecutor<E, R>(
	family: ErFamily,
	buildErDiagram: (input: unknown) => Effect.Effect<BuildErResult, E, R>,
	options: {
		readonly turn?: StudioBuildTurn;
		readonly userMessages?: readonly string[];
		readonly savedErDiagram?: ErDiagram | undefined;
	} = {},
) {
	const userMessages = options.userMessages ?? [];
	const statedAsJson = statedRelationships(userMessages);
	return makeStudioBuildToolExecutor<StudioBuildErInput, BuildErResult, E, R>({
		decode: family.decode,
		build: buildErDiagram,
		rejected: (issue) => ({ ok: false, status: "quality_failed", issues: [issue] }),
		ground: (input) => {
			const typed = correctFieldTypes(input.spec, options.savedErDiagram, userMessages);
			const keyed = removeExtraPrimaryKeys(typed.spec, userMessages);
			const nullable = withStatedNullability(keyed.spec, userMessages);
			const corrected = correctCardinalities(
				{ ...input, spec: nullable.spec },
				userMessages,
				statedAsJson,
			);
			return {
				input: corrected.input,
				issues: [...typed.issues, ...keyed.issues, ...nullable.issues, ...corrected.issues],
			};
		},
		operation: family.operation,
		...(options.turn ? { turn: options.turn } : {}),
	});
}
