import "@tanstack/react-start/server-only";
import {
	type ErCardinality,
	type ErDiagram,
	type ErEntity,
	type ErField,
	type ErRelationship,
	erEntityName,
	erNameKey,
	parseErDiagram,
	parseErEnd,
} from "@sketchi/diagrams/families/er/document";
import { Predicate, Result } from "effect";

import {
	foreignKeyRoles,
	allows,
	asksForWords,
	entityPattern,
	type EndCardinalities,
	isPlural,
	isUniqueColumn,
	readRequest,
} from "./sentence-cardinalities.server";
import {
	answeringPart,
	plainParagraphs,
	withoutBuildTalk,
	withoutDiagramClaims,
} from "./er-prose.server";
import { statedRelationships } from "./stated-cardinalities.server";
import { type StudioTurnOutcome } from "./studio-build-tool.server";

/** The path of the issue about a key Studio corrected, which the reply repeats. */
export const CORRECTED_KEY_PATH = "spec.entities";

export const DRAWN_MARKS: Readonly<Record<ErCardinality, string>> = {
	one: "single bar",
	"zero-or-one": "circle and bar",
	many: "crow's foot",
	"one-or-many": "bar and crow's foot",
	"zero-or-many": "circle and crow's foot",
};

export const rowCount = (cardinality: ErCardinality) =>
	cardinality === "one" ? "exactly one" : cardinality.replaceAll("-", " ");

const MARKDOWN = /[\\`*[\]<>~$&|!]|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu;
const plainText = (label: string) =>
	label.replaceAll(/\s+/gu, " ").replaceAll(MARKDOWN, String.raw`\$&`);

const ASKS_FOR_IDEAS =
	/\b(?:suggest\w*|recommend\w*|improve\w*|ideas?|next|else|should|could|would)\b/iu;
const MAX_RELATIONSHIPS_TOLD = 4;
const MAX_FIELDS_TOLD = 12;

const listed = (names: readonly string[]) =>
	names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names.join("");

function acceptedDiagram(accepted: StudioTurnOutcome["accepted"]): ErDiagram | undefined {
	return accepted?.operation === "buildErDiagram" &&
		Predicate.hasProperty(accepted.result, "normalizedSpec")
		? Result.getOrUndefined(parseErDiagram(accepted.result.normalizedSpec))
		: undefined;
}

/** Whether every relationship is the only one between two different entities, and they are few. */
export function joinsFewPairs({ relationships }: ErDiagram): boolean {
	const pairs = relationships.map(({ from, to }) => [
		...new Set([parseErEnd(from).entity, parseErEnd(to).entity]),
	]);
	return (
		pairs.length > 0 &&
		pairs.length <= MAX_RELATIONSHIPS_TOLD &&
		pairs.every((pair) => pair.length === 2) &&
		new Set(pairs.map((pair) => JSON.stringify(pair.toSorted()))).size === pairs.length
	);
}

const isOneToOnePair = ({ entities, relationships }: ErDiagram) =>
	entities.length === 2 &&
	relationships.every(
		({ fromCardinality, toCardinality }) => !isPlural(fromCardinality) && !isPlural(toCardinality),
	);

function savedField(
	entity: ErEntity,
	added: { readonly field: RegExp; readonly name: string; readonly type?: string | undefined },
): string {
	const owner = plainText(erEntityName(entity));
	const saved = entity.fields.find(({ name }) => added.field.test(name));
	if (!saved) return `The saved ${owner} has no ${plainText(added.name)}.`;
	const type = saved.type ? `with type ${plainText(saved.type)}` : "without a type";
	const asAsked = !added.type || added.type.toLowerCase() === saved.type?.toLowerCase();
	return `${owner} now has ${plainText(saved.name)} ${type}${asAsked ? "" : `, not ${plainText(added.type ?? "")}`}.`;
}

function allFields(entity: ErEntity): string {
	const owner = plainText(erEntityName(entity));
	return entity.fields.length > MAX_FIELDS_TOLD
		? `${owner} has ${entity.fields.length} fields in total.`
		: `The fields of ${owner} are ${listed(entity.fields.map(({ name }) => plainText(name)))}.`;
}

const columnName = (entity: ErEntity, field: ErField) =>
	plainText(`${erEntityName(entity)}.${field.name}`);

const entityOf = (diagram: ErDiagram, end: string) =>
	diagram.entities.find(({ id }) => id === parseErEnd(end).entity);

/** The foreign key that joins one end of a relationship to the other, when it is clear which. */
function foreignKeyAt(diagram: ErDiagram, end: string, other: string): ErField | undefined {
	const [entity, referenced] = [entityOf(diagram, end), entityOf(diagram, other)];
	const { field: named } = parseErEnd(end);
	const { field: otherNamed } = parseErEnd(other);
	const keys = entity?.fields.filter(({ fk }) => fk) ?? [];
	if (named !== undefined) {
		const otherIsKey = referenced?.fields.some(
			({ name, fk }) => fk && otherNamed !== undefined && erNameKey(name) === erNameKey(otherNamed),
		);
		return otherIsKey ? undefined : keys.find(({ name }) => erNameKey(name) === erNameKey(named));
	}
	const joined = diagram.relationships.filter((relationship) =>
		[relationship.from, relationship.to].some((side) => entityOf(diagram, side) === entity),
	);
	const isOnlyKey =
		keys.length === 1 && joined.length === 1 && !referenced?.fields.some(({ fk }) => fk);
	return isOnlyKey ? keys[0] : undefined;
}

/** The foreign key at one end that is unique although that end is drawn with many rows. */
function uniqueKeyAtMany(diagram: ErDiagram, { from, to, ...drawn }: ErRelationship) {
	const [end, other, cardinality] = isPlural(drawn.fromCardinality)
		? [from, to, drawn.fromCardinality]
		: [to, from, drawn.toCardinality];
	const [entity, field] = [entityOf(diagram, end), foreignKeyAt(diagram, end, other)];
	// Two unique keys in one table are often meant as one constraint on the pair.
	const uniqueKeys = entity?.fields.filter(({ fk, unique }) => fk && unique) ?? [];
	return entity &&
		field &&
		uniqueKeys.length < 2 &&
		isPlural(cardinality) &&
		isUniqueColumn(entity, field)
		? { entity, field, cardinality }
		: undefined;
}

/** Says that a key the user wants non-unique does not enforce the single row drawn at its end. */
function nonuniqueKeyNote(
	diagram: ErDiagram,
	{ from, to, fromCardinality, toCardinality, label }: ErRelationship,
	nonunique: readonly { readonly field: ErField }[],
	isOnlyOne: boolean,
): string | undefined {
	for (const [end, other, cardinality] of [
		[from, to, fromCardinality],
		[to, from, toCardinality],
	] as const) {
		const [holder, referenced] = [entityOf(diagram, end), entityOf(diagram, other)];
		const field = foreignKeyAt(diagram, end, other);
		if (!holder || !referenced || !field || isPlural(cardinality)) continue;
		if (isUniqueColumn(holder, field) || !nonunique.some((key) => key.field === field)) continue;
		const [row, one] = [plainText(erEntityName(holder)), plainText(erEntityName(referenced))];
		if (holder === referenced)
			return `Note: ${columnName(holder, field)} is not unique, as you asked, so the key alone does not stop two ${row} rows from holding the same ${plainText(field.name)}. The diagram shows ${rowCount(cardinality)} row at the ${plainText(end)} end.`;
		// Another relationship between the same tables may allow several rows.
		const [shared, shows] = isOnlyOne
			? [`sharing one ${one}`, "The diagram"]
			: [
					`holding the same ${plainText(field.name)}`,
					label ? `“${plainText(label)}”` : "This relationship",
				];
		return `Note: ${columnName(holder, field)} is not unique, as you asked, so the key alone does not stop two ${row} rows from ${shared}. ${shows} shows ${rowCount(cardinality)} ${row} per ${one}.`;
	}
	return undefined;
}

function uniqueKeyWarning(
	{ entity, field, cardinality }: NonNullable<ReturnType<typeof uniqueKeyAtMany>>,
	[holder, referenced]: readonly [string, string],
): string {
	const [reason, change] = field.unique
		? ["is unique", "remove the unique constraint"]
		: ["is the whole primary key", "choose another primary key"];
	return `Warning: ${columnName(entity, field)} ${reason}, so two ${holder} rows cannot share one ${referenced}. This conflicts with ${rowCount(cardinality)} ${holder} rows per ${referenced}. The diagram shows both. To allow several, ${change}.`;
}

/** Says that a foreign key that may be empty does not ensure the row its other end requires. */
function nullableKeyWarning(
	diagram: ErDiagram,
	{ from, to, fromCardinality, toCardinality }: ErRelationship,
): string | undefined {
	for (const [end, other, atOther] of [
		[from, to, toCardinality],
		[to, from, fromCardinality],
	] as const) {
		const [holder, referenced] = [entityOf(diagram, end), entityOf(diagram, other)];
		const field = foreignKeyAt(diagram, end, other);
		if (!holder || !referenced || !field?.nullable || field.pk || atOther !== "one") continue;
		const [row, one] = [holder, referenced].map((entity) => plainText(erEntityName(entity)));
		const role = foreignKeyRoles(diagram).find((key) => key.field === field)?.name;
		const isNoun =
			role !== undefined && !/(?:^|[\s_-])(?:by|to|from|of|for|in|at|on|with)$/iu.test(role);
		const isTable = new RegExp(
			`^${entityPattern(referenced)}(?:[\\s_-]*(?:id|uuid|key|fk))?$`,
			"iu",
		).test(field.name);
		const missing = isNoun ? plainText(role) : isTable ? one : `${one} in ${plainText(field.name)}`;
		const required = holder === referenced ? `at the ${plainText(other)} end` : `${one} per ${row}`;
		return `Warning: ${columnName(holder, field)} is nullable, so ${row} rows can have no ${missing}. This conflicts with exactly one ${required}. The diagram shows both. To require one, make ${columnName(holder, field)} required. To allow none, change that end to zero or one.`;
	}
	return undefined;
}

function savedUniqueness(
	{ entity, field, asksTo }: ReturnType<typeof readRequest>["uniqueKeys"][number],
	keepsForeignKey: boolean,
): string | undefined {
	const column = columnName(entity, field);
	if (asksTo !== "remove")
		return isUniqueColumn(entity, field)
			? undefined
			: `You asked ${asksTo === "keep" ? `to keep ${column} unique` : `for ${column} to be unique`}, but it is not unique in the saved diagram.`;
	const key = field.fk
		? " It is still a foreign key."
		: keepsForeignKey
			? " It is not marked as a foreign key."
			: "";
	if (field.unique) return `${column} is still unique in the saved diagram.${key}`;
	return isUniqueColumn(entity, field)
		? `${column} is still unique, because it is the whole primary key.${key}`
		: `${column} has no unique constraint now.${key}`;
}

/** The keys that are unique in the saved diagram although the user said they are not. */
const savedUniqueAgainst = (
	nonunique: ReturnType<typeof readRequest>["nonuniqueKeys"],
): readonly string[] => [
	...new Set(
		nonunique
			.filter(({ entity, field }) => isUniqueColumn(entity, field))
			.map(
				({ entity, field }) =>
					`You asked for ${columnName(entity, field)} not to be unique, but it is ${field.unique ? "unique in the saved diagram" : "the whole primary key, which is always unique"}.`,
			),
	),
];

const correctedKeyMessages = (issues: unknown): readonly string[] =>
	(Array.isArray(issues) ? issues : []).flatMap((issue: unknown) =>
		Predicate.hasProperty(issue, "ref") &&
		Predicate.hasProperty(issue.ref, "path") &&
		issue.ref.path === CORRECTED_KEY_PATH &&
		Predicate.hasProperty(issue, "message") &&
		typeof issue.message === "string"
			? [issue.message]
			: [],
	);

type BothEnds = Required<EndCardinalities>;

const bothEnds = ({ from, to }: EndCardinalities): BothEnds | undefined =>
	from && to ? { from, to } : undefined;

const amount = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

/** The primary keys of several columns, when the user's latest message is about one. */
function compositeKeys({ entities }: ErDiagram, request: string): string[] {
	if (!/\b(?:primary\s+key|composite)\b/iu.test(request)) return [];
	return entities.flatMap((entity) => {
		const columns = entity.fields.flatMap(({ name, pk }) => (pk ? [plainText(name)] : []));
		return columns.length > 1
			? [`The primary key of ${plainText(erEntityName(entity))} is ${listed(columns)} together.`]
			: [];
	});
}

/**
 * What an ER turn shows around its tool card. The model often names the wrong ends even when the
 * diagram is right, so they come from the diagram; its other text stays unless Studio read the
 * whole request and already answers it.
 */
export function erReply(
	{ accepted, attempted, attempts }: Pick<StudioTurnOutcome, "accepted" | "attempted" | "attempts">,
	userMessages: readonly string[],
): StudioTurnOutcome["drawn"] {
	const request = userMessages.at(-1) ?? "";
	// Before a first build the model only plans aloud; before a later one it says what it fixes.
	const beforeBuild =
		(asks: readonly string[], filter: (text: string) => string) => (text: string) =>
			attempts === 1
				? filter(answeringPart(text, asks))
				: asks.length > 0
					? filter(text)
					: (plainParagraphs(filter(text))[0] ?? "");
	if (!accepted && attempted === "buildErDiagram") {
		const asks = asksForWords(request);
		return {
			preamble: beforeBuild(
				asks,
				withoutDiagramClaims({
					entities: [],
					fields: [],
					asks,
					tellsUniqueness: false,
					tellsNullability: false,
					keepsOffers: false,
				}),
			),
		};
	}
	const diagram = acceptedDiagram(accepted);
	if (!diagram) return undefined;
	const user = readRequest(userMessages, diagram);
	const pairOf = ({ from, to }: ErRelationship) =>
		JSON.stringify([parseErEnd(from).entity, parseErEnd(to).entity].toSorted());
	const pairs = diagram.relationships.map(pairOf);
	const relationships = diagram.relationships.map((relationship) => {
		const isOnlyOne = pairs.filter((pair) => pair === pairOf(relationship)).length === 1;
		const { counts, newMarks, ends } = user.endsOf(relationship);
		return {
			relationship,
			isOnlyOne,
			counted: bothEnds(counts),
			marked: bothEnds(newMarks),
			stated: bothEnds(ends),
		};
	});
	const statesEnds = relationships.some(
		({ counted, marked, stated }) => counted ?? marked ?? stated,
	);
	const changesFields =
		user.addedFields.length > 0 || user.removedFields.length > 0 || user.uniqueKeys.length > 0;
	const answersAll =
		!user.asksForMore &&
		relationships.length > 0 &&
		relationships.length <= MAX_RELATIONSHIPS_TOLD &&
		(statesEnds || changesFields || isOneToOnePair(diagram));

	const nameAt = (end: string) => {
		const { entity: id } = parseErEnd(end);
		const entity = diagram.entities.find((candidate) => candidate.id === id);
		return plainText(entity ? erEntityName(entity) : id);
	};
	const tellsCounts = relationships.length <= MAX_RELATIONSHIPS_TOLD;
	const told = relationships.map(({ relationship, isOnlyOne, counted, marked, stated }) => {
		const [from, to] = [nameAt(relationship.from), nameAt(relationship.to)];
		const drawn = { from: relationship.fromCardinality, to: relationship.toCardinality };
		const isDrawn = (ends: BothEnds) => allows(ends.from, drawn.from) && allows(ends.to, drawn.to);
		const joinsItself = parseErEnd(relationship.from).entity === parseErEnd(relationship.to).entity;
		const [atFrom, atTo] = joinsItself
			? [plainText(relationship.from), plainText(relationship.to)]
			: [from, to];
		const marks = (ends: BothEnds) =>
			`a ${DRAWN_MARKS[ends.from]} at ${atFrom} and a ${DRAWN_MARKS[ends.to]} at ${atTo}`;
		const line = (each: string, other: string, atOther: ErCardinality) =>
			`- Each ${each} has ${rowCount(atOther)} ${other}${isPlural(atOther) ? " rows" : ""}, with a ${DRAWN_MARKS[atOther]} at the ${other} end.`;
		const note =
			counted && marked && marks(counted) !== marks(marked)
				? `Your sentences and markers disagree. The sentences put ${marks(counted)}. The markers put ${marks(marked)}. The diagram follows ${isDrawn(marked) ? "the markers" : isDrawn(counted) ? "the sentences" : "neither exactly"}.`
				: stated && !isDrawn(stated)
					? `This differs from your request, which puts ${marks(stated)}.`
					: undefined;
		const conflict = uniqueKeyAtMany(diagram, relationship);
		const warning =
			conflict &&
			uniqueKeyWarning(
				conflict,
				conflict.entity.id === parseErEnd(relationship.from).entity ? [from, to] : [to, from],
			);
		const label = relationship.label ? ` with “${plainText(relationship.label)}”` : "";
		const endLine = (end: string, cardinality: ErCardinality) =>
			`- The ${plainText(end)} end has ${rowCount(cardinality)}${isPlural(cardinality) ? " rows" : " row"}, with a ${DRAWN_MARKS[cardinality]}.`;
		const facts = [
			`The diagram joins ${joinsItself ? `${from} to itself` : `${from} and ${to}`}${label}.`,
			joinsItself
				? `${endLine(relationship.from, drawn.from)}\n${endLine(relationship.to, drawn.to)}`
				: `${line(to, from, drawn.from)}\n${line(from, to, drawn.to)}`,
			...(note ? [note] : []),
		];
		const keyNote =
			tellsCounts ||
			user.statesNonunique ||
			user.statesCounts ||
			user.uniqueKeys.some(({ asksTo }) => asksTo === "remove")
				? nonuniqueKeyNote(diagram, relationship, user.nonuniqueKeys, isOnlyOne)
				: undefined;
		const nullableWarning = nullableKeyWarning(diagram, relationship);
		return {
			facts,
			tellsUniqueness: warning !== undefined || keyNote !== undefined,
			tellsNullability: nullableWarning !== undefined,
			warnings: [warning, nullableWarning, keyNote].filter((text) => text !== undefined),
		};
	});
	// The first diagram has no earlier key the user could have seen change.
	const correctedKeys =
		userMessages.length > 1 && Predicate.hasProperty(accepted?.result, "issues")
			? correctedKeyMessages(accepted.result.issues)
			: [];
	const statement = [
		...correctedKeys.map(plainText),
		...user.addedFields.flatMap(({ entity, ...added }) =>
			entity ? [savedField(entity, added)] : [],
		),
		...user.removedFields.map(({ entity, name, field }) =>
			entity.fields.some((saved) => field.test(saved.name))
				? `The saved ${plainText(erEntityName(entity))} still has ${plainText(name)}.`
				: `${plainText(erEntityName(entity))} no longer has ${plainText(name)}.`,
		),
		...[
			...new Set(
				[...user.addedFields, ...user.removedFields].flatMap(({ entity }) => entity ?? []),
			),
		]
			.filter(({ fields }) => fields.length > 1)
			.map(allFields),
		...user.uniqueKeys.flatMap((key) => savedUniqueness(key, user.keepsForeignKey) ?? []),
		...(user.statesNonunique ? savedUniqueAgainst(user.nonuniqueKeys) : []),
		...compositeKeys(diagram, request),
		...told.flatMap(({ facts, warnings }) => (tellsCounts ? [...facts, ...warnings] : warnings)),
	].join("\n\n");

	const isSpecific = user.isSpecific || statedRelationships([request]).length > 0;
	const withoutClaims = withoutDiagramClaims({
		entities: diagram.entities.flatMap((entity) => [entity.id, erEntityName(entity)]),
		fields: diagram.entities.flatMap((entity) => entity.fields.map(({ name }) => name)),
		asks: user.asks,
		tellsUniqueness: user.uniqueKeys.length > 0 || told.some((about) => about.tellsUniqueness),
		tellsNullability: told.some((about) => about.tellsNullability),
		keepsOffers: !isSpecific || user.asks.some((ask) => ASKS_FOR_IDEAS.test(ask)),
	});
	const withoutTalk = withoutBuildTalk({
		names: [
			...diagram.entities.flatMap(({ id, name, fields }) => [
				id,
				name ?? "",
				...fields.map((field) => field.name),
			]),
			...diagram.relationships.map(({ label }) => label ?? ""),
		],
		asks: user.asks,
		report: statement,
		isSpecific,
	});
	return {
		preamble: beforeBuild(user.asks, withoutClaims),
		reply: (text) => {
			const rest = answersAll && user.asks.length === 0 ? "" : withoutTalk(withoutClaims(text));
			const other =
				isSpecific && user.asks.length === 0 ? plainParagraphs(rest).join("\n\n") : rest;
			return (
				[statement, other].filter(Boolean).join("\n\n") ||
				`The saved diagram has ${amount(diagram.entities.length, "table")} and ${amount(diagram.relationships.length, "relationship")}.`
			);
		},
	};
}
