import "@tanstack/react-start/server-only";
import {
	type ErCardinality,
	ErRelationship,
	erNameKey,
	parseErEnd,
	resolveErShorthand,
} from "@sketchi/diagrams/families/er/document";
import { Option, Predicate, Schema } from "effect";

type StatedRelationship = Pick<ErRelationship, "from" | "to" | "fromCardinality" | "toCardinality">;

const QUOTED = String.raw`"(?:\\.|[^"\\])*"`;
const FLAT_OBJECT = new RegExp(String.raw`\{(?:[^{}"]|${QUOTED})*\}`, "gu");
const QUOTED_TEXT = new RegExp(QUOTED, "gu");
const decodeObject = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));
const isStatedRelationship = Schema.is(
	Schema.Struct({
		from: ErRelationship.fields.from,
		to: ErRelationship.fields.to,
		fromCardinality: ErRelationship.fields.fromCardinality,
		toCardinality: ErRelationship.fields.toCardinality,
	}),
);

const NOT_NEGATED = String.raw`(?<!(?:\b(?:not|never|without|than|instead\s+of)|n['’]t)\s+(?:(?!but\b)[\w-]+\s+){0,4})`;
const CORRECT = String.raw`${NOT_NEGATED}(?<!\b(?:the|these|those|is|are)\s+)\b(?:correct|fix)(?:ing)?\s+(?:(?:rather\s+than|instead\s+of)\s+[\w-]+\s+)?(?:(?!(?:and|but|while|keep|leave|preserve)\b)[\w-]+\s+){0,4}?`;
const CORRECTS_CARDINALITIES = new RegExp(
	String.raw`${CORRECT}cardinalit(?:y|ies)\b|\bwith\s+(?:(?:the|its|any|all)\s+)?cardinalities\s+corrected\b`,
	"iu",
);
const CORRECTS_DIAGRAM = new RegExp(
	String.raw`${CORRECT}(?:erd|er\s+diagram|relationships?|inconsistenc(?:y|ies))(?=\s*(?:$|[.,:;!?(\n]|(?:and|but|in|so)\b))`,
	"iu",
);

function asksForCorrection(message: string): boolean {
	const prose = message.replaceAll(QUOTED_TEXT, "quoted");
	return (
		CORRECTS_CARDINALITIES.test(prose) ||
		(!/\bcardinalit/iu.test(prose) && CORRECTS_DIAGRAM.test(prose))
	);
}

function relationshipsWrittenIn(message: string): StatedRelationship[] {
	return [...message.matchAll(FLAT_OBJECT)].flatMap(([text]) => {
		const resolved = resolveErShorthand({
			relationships: [Option.getOrUndefined(decodeObject(text))],
		});
		const relationships = Predicate.isObject(resolved) ? resolved["relationships"] : undefined;
		return Array.isArray(relationships) ? relationships.filter(isStatedRelationship) : [];
	});
}

function sameEnd(left: string, right: string): boolean {
	const [one, other] = [parseErEnd(left), parseErEnd(right)];
	return (
		erNameKey(one.entity) === erNameKey(other.entity) &&
		(one.field === undefined ||
			other.field === undefined ||
			erNameKey(one.field) === erNameKey(other.field))
	);
}

function cardinalitiesAt(
	stated: StatedRelationship,
	{ from, to }: Pick<ErRelationship, "from" | "to">,
): readonly [ErCardinality, ErCardinality] | undefined {
	if (sameEnd(stated.from, from) && sameEnd(stated.to, to))
		return [stated.fromCardinality, stated.toCardinality];
	if (sameEnd(stated.from, to) && sameEnd(stated.to, from))
		return [stated.toCardinality, stated.fromCardinality];
	return undefined;
}

/** The relationships the user wrote out as JSON and has not since replaced or asked to correct. */
export function statedRelationships(messages: readonly string[]): readonly StatedRelationship[] {
	return messages.reduce<readonly StatedRelationship[]>((stated, message) => {
		if (asksForCorrection(message)) return [];
		const written = relationshipsWrittenIn(message);
		return [
			...stated.filter((earlier) => !written.some((later) => cardinalitiesAt(later, earlier))),
			...written,
		];
	}, []);
}

export function writesAsJson(
	message: string,
	relationship: Pick<ErRelationship, "from" | "to">,
): boolean {
	return relationshipsWrittenIn(message).some(
		(written) => cardinalitiesAt(written, relationship) !== undefined,
	);
}

export function isAsStated(
	stated: readonly StatedRelationship[],
	relationship: ErRelationship,
): boolean {
	return stated.some((candidate) => {
		const pair = cardinalitiesAt(candidate, relationship);
		return pair?.[0] === relationship.fromCardinality && pair[1] === relationship.toCardinality;
	});
}
