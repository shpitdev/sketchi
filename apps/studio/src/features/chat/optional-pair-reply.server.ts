import "@tanstack/react-start/server-only";
import {
	type ErCardinality,
	type ErDiagram,
	erEntityName,
	parseErDiagram,
	parseErEnd,
} from "@sketchi/diagrams/families/er/document";
import { Predicate, Result } from "effect";

import { type EndCardinalities, endsStatedByUser } from "./sentence-cardinalities.server";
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

const plainText = (label: string) =>
	label.replaceAll(/\s+/gu, " ").replaceAll(/[!-/:-@[-`{-~]/gu, String.raw`\$&`);

function drawnPair(accepted: StudioTurnOutcome["accepted"]): ErDiagram | undefined {
	if (accepted?.operation !== "buildErDiagram") return undefined;
	const diagram = Predicate.hasProperty(accepted.result, "normalizedSpec")
		? Result.getOrUndefined(parseErDiagram(accepted.result.normalizedSpec))
		: undefined;
	const [relationship, ...others] = diagram?.relationships ?? [];
	if (!diagram || !relationship || others.length > 0 || diagram.entities.length !== 2)
		return undefined;
	const { from, to, fromCardinality, toCardinality } = relationship;
	const joinsTwo = parseErEnd(from).entity !== parseErEnd(to).entity;
	const isOneToOne = [fromCardinality, toCardinality].every(
		(cardinality) => cardinality === "one" || cardinality === "zero-or-one",
	);
	return joinsTwo && isOneToOne ? diagram : undefined;
}

const SENTENCE = /\S.*?(?:[.!?](?=\s|$)|$)\s*/gmu;
const TELLS_MARKS = /\b(?:circles?|bars?|markers?|cardinalit(?:y|ies)|consistent|conflict)\b/iu;
const TELLS_COUNTS =
	/\b(?:each|every|one|zero|single|optional|mandatory|required|must|may|can)\b/iu;

/**
 * What the reply says about an accepted diagram of one one-to-one relationship. The model often
 * names the wrong ends even when the diagram is right, so the ends come from the diagram.
 */
export function optionalPairReply(
	accepted: StudioTurnOutcome["accepted"],
	userMessages: readonly string[],
): StudioTurnOutcome["drawn"] {
	const diagram = drawnPair(accepted);
	const relationship = diagram?.relationships[0];
	if (!diagram || !relationship) return undefined;
	const nameAt = (end: string) => {
		const { entity: id } = parseErEnd(end);
		const entity = diagram.entities.find((candidate) => candidate.id === id);
		return entity ? erEntityName(entity) : id;
	};
	const names = [nameAt(relationship.from), nameAt(relationship.to)] as const;
	const [from, to] = [plainText(names[0]), plainText(names[1])];
	const drawn = { from: relationship.fromCardinality, to: relationship.toCardinality };
	const user = endsStatedByUser(userMessages, diagram, relationship);

	const matches = (ends: EndCardinalities) => ends.from === drawn.from && ends.to === drawn.to;
	const marks = (ends: EndCardinalities) =>
		ends.from && ends.to
			? `${DRAWN_MARKS[ends.from]} at ${from}, ${DRAWN_MARKS[ends.to]} at ${to}`
			: undefined;
	const [counted, marked, stated] = [marks(user.counts), marks(user.newMarks), marks(user.latest)];
	const note =
		counted && marked && counted !== marked
			? `Your sentences and markers disagree: the sentences mean ${counted}; the markers are ${marked}. The diagram follows ${matches(user.newMarks) ? "the markers" : matches(user.counts) ? "the sentences" : "neither exactly"}.`
			: stated && !matches(user.latest)
				? `This differs from what you stated: ${stated}.`
				: undefined;
	const label = relationship.label ? ` “${plainText(relationship.label)}”` : "";
	return {
		ends: [
			`The diagram joins ${from} and ${to} with one relationship${label}:`,
			`- Each ${to} has ${rowCount(drawn.from)} ${from}: ${DRAWN_MARKS[drawn.from]} at the ${from} end.\n- Each ${from} has ${rowCount(drawn.to)} ${to}: ${DRAWN_MARKS[drawn.to]} at the ${to} end.`,
			...(note ? [note] : []),
		].join("\n\n"),
		withoutEnds: (text) =>
			user.understood
				? ""
				: text
						.replaceAll(SENTENCE, (sentence) => {
							const named = names.some((name) =>
								sentence.toLowerCase().includes(name.toLowerCase()),
							);
							return TELLS_MARKS.test(sentence) || (named && TELLS_COUNTS.test(sentence))
								? ""
								: sentence;
						})
						.trim(),
	};
}
