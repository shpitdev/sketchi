import "@tanstack/react-start/server-only";
import {
	type ErCardinality,
	type ErDiagram,
	type ErEntity,
	type ErRelationship,
	parseErEnd,
} from "@sketchi/diagrams/families/er/document";

import { writesAsJson } from "./stated-cardinalities.server";

type SentenceCardinality = Extract<ErCardinality, "one" | "zero-or-one">;
type EndCardinalities = Partial<Record<"from" | "to", SentenceCardinality>>;

const words = (...alternatives: readonly string[]) =>
	new RegExp(String.raw`\b(?:${alternatives.join("|")})\b`, "iu");

const ZERO_OR_ONE = String.raw`(?:zero|0)[\s-]or[\s-](?:one|1)|one\s+or\s+zero|0\.\.1|(?:at\s+most|no\s+more\s+than)\s+(?:one|1)`;
const EXACTLY_ONE = String.raw`exactly\s+(?:one|1)|one\s+and\s+only\s+one|1\.\.1`;
const CLAUSE_START = String.raw`(?<=^\W*|[,:(]\s*|\b(?:so|that|and|while|whereas|but|where|with|now|then)\s+)`;
const CLAUSE_END = String.raw`(?=\s*(?:$|[.,;:!?)]|(?:and|but|while|whereas)\b))`;
const VERB = String.raw`(?:(?:is|are|be)\s+)?(?!(?:not|never|no|without|lacks?|excludes?|and|or|with|for|to|from|per|of)\b)[a-z]+(?:\s+(?:to|by|with|for|in|on|at|of|from|as))?`;

const IMPERATIVE_REVERSAL = words(
	"swap",
	"switch",
	"reverse",
	"flip",
	"invert",
	"exchange",
	"opposite",
	String.raw`other\s+way`,
	String.raw`vice\s+versa`,
);
const DISPUTES_A_DRAWING = words(
	"reversed",
	"swapped",
	"flipped",
	"inverted",
	"backwards?",
	"wrong",
	"incorrect",
	"mistaken?",
	"fix",
	"correct",
);
const MARKS_AN_END =
	/\b(?:from|to)[\s_]?cardinality\b|\b(?:at|on)\s+the\s+(?:[\w.]+\s+){1,3}(?:end|side)\b|[|o{}<>\d*]\s*(?:--|\.\.|[–—])\s*[|o{}<>\d*]/iu;
const NOT_ASSERTED =
	/\b(?:not|never|no\s+longer|instead|rather|unless|if|whether|when|was|were|previously|current(?:ly)?|used\s+to|before|until|except|without|per|wrong|incorrect|false|mistake|sa(?:ys?|id)|shows?)\b|n't\b|\?\s*$/iu;
const LIMITS_A_PAIR = words(
	"each",
	"every",
	"must",
	"may",
	"can",
	"needs?",
	"without",
	"zero",
	"many",
	"optional",
	"mandatory",
	"required?",
	String.raw`at\s+(?:most|least)`,
);
const MAY_CHANGE_AN_END = words(
	"each",
	"every",
	"must",
	"may",
	"needs?",
	"without",
	"zero",
	"one",
	"[01]",
	"many",
	"multiple",
	"single",
	"optional",
	"mandatory",
	"required?",
	"null(?:able)?",
	"cardinalit(?:y|ies)",
	"ends?",
	"sides?",
	"multiplicit(?:y|ies)",
	"undo",
	"revert",
	"restore",
	"back",
	"previous",
	"original",
	"earlier",
	"first",
	"last",
	"version",
);
const CHANGES_SOMETHING_ELSE = words(
	"rename",
	"relabel",
	"retitle",
	"names?",
	"labels?",
	"titles?",
	"fields?",
	"columns?",
	"attributes?",
	"types?",
	"entit(?:y|ies)",
	"tables?",
	"colou?rs?",
	"layout",
);
const KEEPS_CARDINALITIES =
	/\b(?:keep|keeping|preserve|preserving|leave|leaving|not\s+change|without\s+changing)\s+(?:(?!(?:swap|switch|reverse|flip|invert|exchange|change|make|set|fix|correct|update|but)\b)[\w-]+,?\s+){0,8}?cardinalit(?:y|ies)\b/giu;

function namePattern(entity: ErEntity): string {
	const names = [entity.id, entity.name ?? entity.id].map((name) => {
		const parts = name.replaceAll(/(?<=[a-z\d])(?=[A-Z])/gu, " ").match(/[\p{L}\p{N}]+/gu) ?? [];
		const last = parts.pop() ?? "";
		const plural = /(?:ies|y)$/iu.test(last)
			? `${last.replace(/(?:ies|y)$/iu, "")}(?:y|ies|ys)`
			: `${last.replace(/(?<=ss|x|ch|sh)es$|(?<!s)s$/iu, "")}(?:s|es)?`;
		return [...parts, plural].join(String.raw`[\s_-]*`);
	});
	return String.raw`(?<![\w.-])(?:${[...new Set(names)].join("|")})(?!['\w-]|\.\w)`;
}

function sentencesIn(message: string): string[] {
	return message
		.replaceAll("’", "'")
		.replaceAll(/[*`]/gu, "")
		.replaceAll(/["“]([^"“”\n]*)["”]/gu, (_quote, text: string) =>
			text.trim().split(/\s+/u).length > 3 ? "quoted" : text,
		)
		.replaceAll(KEEPS_CARDINALITIES, " ")
		.split(/(?<=[.;!?])\s+|\n+/u);
}

function sentenceReader(diagram: ErDiagram, from: ErEntity, to: ErEntity) {
	const [fromName, toName] = [namePattern(from), namePattern(to)];
	const [mentionsFrom, mentionsTo] = [new RegExp(fromName, "iu"), new RegExp(toName, "iu")];
	const others = diagram.entities
		.filter((entity) => entity !== from && entity !== to)
		.map((entity) => new RegExp(namePattern(entity), "iu"));
	const statement = (subject: string, object: string, modals: string, cardinality: string) =>
		new RegExp(
			String.raw`${CLAUSE_START}(?:each|every|any|an?)\s+${subject}\s+(?:(?:still|now|also|always|${modals})\s+){0,2}${VERB}\s+(?:${cardinality})\s+${object}${CLAUSE_END}`,
			"giu",
		);
	const statements = (
		[
			["to", fromName, toName],
			["from", toName, fromName],
		] as const
	).flatMap(([end, subject, object]) => [
		{
			end,
			cardinality: "zero-or-one" as const,
			pattern: statement(subject, object, "must|should|will|can|may", ZERO_OR_ONE),
		},
		{
			end,
			cardinality: "one" as const,
			pattern: statement(subject, object, "must|should|will", EXACTLY_ONE),
		},
	]);

	/** The ends one message states, or undefined when it may say something else about them. */
	return (message: string): EndCardinalities | undefined => {
		const ends: EndCardinalities = {};
		const unread: string[] = [];
		for (const sentence of sentencesIn(message)) {
			let rest = sentence;
			for (const { end, cardinality, pattern } of statements) {
				const without = rest.replaceAll(pattern, " ");
				if (without === rest) continue;
				if (ends[end] !== undefined && ends[end] !== cardinality) return undefined;
				ends[end] = cardinality;
				rest = without;
			}
			const states = rest !== sentence;
			if (states && NOT_ASSERTED.test(rest)) return undefined;
			if (IMPERATIVE_REVERSAL.test(rest) || MARKS_AN_END.test(rest)) return undefined;
			if ((ends.from ?? ends.to) !== undefined && DISPUTES_A_DRAWING.test(rest)) return undefined;
			unread.push(rest);
		}
		const statesBoth = ends.from !== undefined && ends.to !== undefined;
		const unclear = unread.some((rest) => {
			const mentionsBoth = mentionsFrom.test(rest) && mentionsTo.test(rest);
			if (mentionsBoth && LIMITS_A_PAIR.test(rest)) return true;
			if (statesBoth || (!mentionsBoth && others.some((other) => other.test(rest)))) return false;
			return MAY_CHANGE_AN_END.test(rest) || DISPUTES_A_DRAWING.test(rest);
		});
		const statesNone = ends.from === undefined && ends.to === undefined;
		if (unclear || (statesNone && !unread.some((rest) => CHANGES_SOMETHING_ELSE.test(rest))))
			return undefined;
		return ends;
	};
}

/**
 * Whether the user's sentences put exactly this one-to-one pair on the opposite ends. "Each A has
 * zero or one B" counts the B rows, so it states the cardinality at B.
 */
export function sentencesStateReverse(
	messages: readonly string[],
	diagram: ErDiagram,
	relationship: ErRelationship,
): boolean {
	const { fromCardinality, toCardinality } = relationship;
	const cardinalities: readonly ErCardinality[] = [fromCardinality, toCardinality];
	if (!cardinalities.includes("one") || !cardinalities.includes("zero-or-one")) return false;
	const entityAt = (end: string) =>
		diagram.entities.find((entity) => entity.id === parseErEnd(end).entity);
	const [from, to] = [entityAt(relationship.from), entityAt(relationship.to)];
	if (!from || !to || from === to) return false;
	const joinsThePair = ({ from: one, to: other }: ErRelationship) => {
		const ends = [entityAt(one), entityAt(other)];
		return ends.includes(from) && ends.includes(to);
	};
	if (diagram.relationships.filter(joinsThePair).length > 1) return false;
	const read = sentenceReader(diagram, from, to);
	const stated = messages.reduce<EndCardinalities>((earlier, message) => {
		const ends = writesAsJson(message, relationship) ? undefined : read(message);
		return ends ? { ...earlier, ...ends } : {};
	}, {});
	return stated.from === toCardinality && stated.to === fromCardinality;
}
