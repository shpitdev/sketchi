import "@tanstack/react-start/server-only";
import {
	type ErCardinality,
	type ErDiagram,
	type ErEntity,
	erEntityName,
	parseErDiagram,
	parseErEnd,
} from "@sketchi/diagrams/families/er/document";
import { Predicate, Result } from "effect";

import {
	allows,
	type EndCardinalities,
	isPlural,
	readRequest,
} from "./sentence-cardinalities.server";
import { type StudioTurnOutcome } from "./studio-build-tool.server";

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

const MAX_RELATIONSHIPS_TOLD = 4;

function acceptedDiagram(accepted: StudioTurnOutcome["accepted"]): ErDiagram | undefined {
	return accepted?.operation === "buildErDiagram" &&
		Predicate.hasProperty(accepted.result, "normalizedSpec")
		? Result.getOrUndefined(parseErDiagram(accepted.result.normalizedSpec))
		: undefined;
}

/** Whether every relationship is the only one between two different entities, and they are few. */
function joinsFewPairs({ relationships }: ErDiagram): boolean {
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

const SENTENCE = /\S.*?(?:[.!?](?=\s|$)|$)\s*/gmu;
const CODE_BLOCK = /(```[\s\S]*?(?:```|$))/u;
const TELLS_MARKS =
	/\b(?:circles?|bars?|crow['’]?s[\s-]f(?:oo|ee)t|markers?|cardinalit(?:y|ies)|consistent|conflict)\b/iu;
const TELLS_COUNTS =
	/\b(?:each|every|one|many|multiple|zero|single|optional|mandatory|required|must|may|can)\b/iu;
const TELLS_CONSTRAINTS = /\b(?:nullable|unique(?:ness)?|not[\s-]null)\b/iu;
const ASKS_ABOUT_CONSTRAINTS =
	/\b(?:null(?:able)?|unique(?:ness)?|constraints?|suggest\w*|recommend\w*|improve\w*)\b/iu;

type BothEnds = Required<EndCardinalities>;

const bothEnds = ({ from, to }: EndCardinalities): BothEnds | undefined =>
	from && to ? { from, to } : undefined;

/**
 * What the reply says about an accepted diagram whose ends the user stated, or of one one-to-one
 * relationship. The model often names the wrong ends even when the diagram is right, so the ends
 * come from the diagram.
 */
export function erReply(
	accepted: StudioTurnOutcome["accepted"],
	userMessages: readonly string[],
): StudioTurnOutcome["drawn"] {
	const diagram = acceptedDiagram(accepted);
	if (!diagram || !joinsFewPairs(diagram)) return undefined;
	const user = readRequest(userMessages, diagram);
	const relationships = diagram.relationships.map((relationship) => {
		const { counts, newMarks, ends } = user.endsOf(relationship);
		return {
			relationship,
			counted: bothEnds(counts),
			marked: bothEnds(newMarks),
			stated: bothEnds(ends),
		};
	});
	const statesEnds = relationships.some(
		({ counted, marked, stated }) => counted ?? marked ?? stated,
	);
	if (!statesEnds && !isOneToOnePair(diagram)) return undefined;

	const nameAt = (end: string) => {
		const { entity: id } = parseErEnd(end);
		const entity = diagram.entities.find((candidate) => candidate.id === id);
		return plainText(entity ? erEntityName(entity) : id);
	};
	const told = relationships.map(({ relationship, counted, marked, stated }) => {
		const [from, to] = [nameAt(relationship.from), nameAt(relationship.to)];
		const drawn = { from: relationship.fromCardinality, to: relationship.toCardinality };
		const isDrawn = (ends: BothEnds) => allows(ends.from, drawn.from) && allows(ends.to, drawn.to);
		const marks = (ends: BothEnds) =>
			`a ${DRAWN_MARKS[ends.from]} at ${from} and a ${DRAWN_MARKS[ends.to]} at ${to}`;
		const line = (each: string, other: string, atOther: ErCardinality) =>
			`- Each ${each} has ${rowCount(atOther)} ${other}${isPlural(atOther) ? " rows" : ""}, with a ${DRAWN_MARKS[atOther]} at the ${other} end.`;
		const note =
			counted && marked && marks(counted) !== marks(marked)
				? `Your sentences and markers disagree. The sentences put ${marks(counted)}. The markers put ${marks(marked)}. The diagram follows ${isDrawn(marked) ? "the markers" : isDrawn(counted) ? "the sentences" : "neither exactly"}.`
				: stated && !isDrawn(stated)
					? `This differs from your request, which puts ${marks(stated)}.`
					: undefined;
		const label = relationship.label ? ` with “${plainText(relationship.label)}”` : "";
		return [
			`The diagram joins ${from} and ${to}${label}.`,
			`${line(to, from, drawn.from)}\n${line(from, to, drawn.to)}`,
			...(note ? [note] : []),
		].join("\n\n");
	});
	const statement = [
		...user.addedFields.flatMap(({ entity, ...added }) =>
			entity ? [savedField(entity, added)] : [],
		),
		...told,
	].join("\n\n");

	const names = diagram.entities.map((entity) => erEntityName(entity).toLowerCase());
	const fields = new Set(
		diagram.entities.flatMap((entity) => entity.fields.map(({ name }) => name.toLowerCase())),
	);
	const asksAboutConstraints = user.asks.some((ask) => ASKS_ABOUT_CONSTRAINTS.test(ask));
	const isUnaskedOrAboutEnds = (sentence: string) => {
		const words = sentence.toLowerCase();
		const named = names.some((name) => words.includes(name));
		const namesField = words.match(/[\p{L}\p{N}_-]+/gu)?.some((word) => fields.has(word));
		return (
			(TELLS_MARKS.test(sentence) && (named || !user.asksAboutMarks)) ||
			(named && TELLS_COUNTS.test(sentence)) ||
			((named || namesField) && !asksAboutConstraints && TELLS_CONSTRAINTS.test(sentence))
		);
	};
	const withoutEnds = (text: string) =>
		text
			.split(CODE_BLOCK)
			.map((part) =>
				part.startsWith("```")
					? part
					: part
							.replaceAll(SENTENCE, (sentence) => (isUnaskedOrAboutEnds(sentence) ? "" : sentence))
							.trim(),
			)
			.filter(Boolean)
			.join("\n\n");
	const asked = new Set(user.asks.flatMap((ask) => ask.toLowerCase().match(/\p{L}{5,}/gu) ?? []));
	return {
		preamble: (text) => {
			const paragraphs = text.split(/\n{2,}/u);
			const answers = (paragraph: string) =>
				(paragraph.toLowerCase().match(/\p{L}{5,}/gu) ?? []).some((word) => asked.has(word));
			const first = paragraphs.findIndex(answers);
			return first < 0
				? ""
				: withoutEnds(paragraphs.slice(first, paragraphs.findLastIndex(answers) + 1).join("\n\n"));
		},
		reply: (text) =>
			[statement, user.asks.length > 0 ? withoutEnds(text) : ""].filter(Boolean).join("\n\n"),
	};
}
