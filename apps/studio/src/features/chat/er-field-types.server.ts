import "@tanstack/react-start/server-only";
import type { BuildIssue } from "@sketchi/diagrams/build/build-issue";
import {
	type ErDiagram,
	type ErDocument,
	type ErEntity,
	type ErField,
	erEntityName,
	erNameKey,
	normalizeEr,
} from "@sketchi/diagrams/families/er/document";

import { asksForUnique, nullabilityStated, readRequest } from "./sentence-cardinalities.server";

const KEY_MARK =
	/(?:^|(?<=[\s,(]))(?:primary[\s_-]*key|foreign[\s_-]*key|non[\s_-]?unique|not[\s_-]null|unique(?:[\s_-]*key)?|nullable|required|pk|fk|uk|uq)(?=$|[\s,)])/giu;
const DRAWS_ANEW =
	/^\s*(?:(?:please|now|then|can you|could you),? )*(?:draw|sketch|design|build|show|create|generate|make (?:me )?an?)\b/imu;
const DROPS_TYPES =
	/^(?:(?!\b(?:not|never)\b|n['’]t\b)[^.;\n])*\b(?:remove|drop|delete|hide|omit|no|without(?! \w+ing\b))\b(?:(?!\b(?:keep|preserv|leav|retain|chang|unchanged))[^.;\n])*\btypes?\b/iu;
const KEEPS_OTHERS =
	/\b(?:all|every|each|both)(?: (?:of|the|its|their|other|existing|remaining|current))* (?:other|existing|remaining|current|entities|tables|relationships|cardinalities|ends)\b/giu;
const ADDED_TYPE = /(?<![\w-])(?:[\w-]+\.)?([\w-]+) (?:column |field )?of type [\w-]+/giu;
const SPEAKS_OF_COLUMNS = /\b(?:it|its|all|each|every|both|they|them|their)\b/iu;

const escaped = (text: string) => text.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
const asWord = (text: string) => String.raw`(?<![\w-])${escaped(text)}(?![\w-])`;
const columnWord = (name: string) =>
	String.raw`(?<![\w-])${(name.match(/[\p{L}\p{N}]+/gu) ?? []).join(String.raw`[\s_-]*`)}(?![\w-])`;

/** The data type in a type that the model filled with key marks, as in "fk" or "uuid FK". */
const withoutKeyMarks = (type: string) =>
	type
		.replaceAll(KEY_MARK, " ")
		.replaceAll(/\(\s*\)|^[\s,]+|[\s,]+$/gu, "")
		.replaceAll(/\s+/gu, " ")
		.trim();

/** The flags that key marks in a type stand for. A constraint also needs the user's request. */
const flagsMarked = (
	{ name, type = "", fk }: ErField,
	before: ErField | undefined,
	request: string,
) => ({
	...(/\b(?:pk|primary)/iu.test(type) && (!fk || !before || before.pk) ? { pk: true } : {}),
	...(/\b(?:fk|foreign)/iu.test(type) ? { fk: true } : {}),
	...(/(?<!\bnon[\s_-]?)\b(?:unique|uk|uq)\b/iu.test(type) && asksForUnique([request], name)
		? { unique: true }
		: {}),
	...(/\bnullable\b/iu.test(type) && nullabilityStated([request], name).nullable
		? { nullable: true }
		: {}),
});

/** Whether the user wrote this type for this column, in JSON or in a sentence such as "a of type b". */
function writesType(messages: readonly string[], name: string, type: string): boolean {
	const [column, word] = [columnWord(name), asWord(type)];
	const inJson = String.raw`\{[^{}]*"name"\s*:\s*"${escaped(name)}"[^{}]*\}`;
	const typeInJson = new RegExp(String.raw`"type"\s*:\s*"${escaped(type)}"`, "iu");
	const inWords = new RegExp(
		String.raw`${column} (?:column |field )?(?:is |be )?(?:of |with )?(?:the )?type ${word}|\btype (?:of|for) (?:the )?(?:[\w-]+\.)?${column}[^.;\n]{0,40} (?:to|be|is|as) ${word}`,
		"iu",
	);
	return messages.some(
		(message) =>
			inWords.test(message) ||
			[...message.matchAll(new RegExp(inJson, "giu"))].some(([json]) => typeInJson.test(json)),
	);
}

/** Whether the request may give a column this type, so that it is not one the model made up. */
function mayChangeType(request: string, name: string, type: string | undefined): boolean {
	const sentences = (text: string) => text.split(/(?<=[.;!?])\s+|\n+/u);
	if (type === undefined) return sentences(request).some((text) => DROPS_TYPES.test(text));
	const column = new RegExp(columnWord(name), "iu");
	const word = new RegExp(asWord(type), "iu");
	const others = request
		.replaceAll(KEEPS_OTHERS, "")
		.replaceAll(ADDED_TYPE, (text, added: string) =>
			column.test(added) || /^(?:keys?|it|columns?|fields?|ids?|is|be|as)$/iu.test(added)
				? text
				: "",
		);
	return sentences(others).some(
		(sentence) =>
			word.test(sentence) && (column.test(sentence) || SPEAKS_OF_COLUMNS.test(sentence)),
	);
}

const savedField = (saved: ErDiagram | undefined, entity: ErEntity, field: ErField) =>
	(
		saved?.entities.find(({ id }) => erNameKey(id) === erNameKey(entity.id)) ??
		saved?.entities.find(
			(other) => erNameKey(erEntityName(other)) === erNameKey(erEntityName(entity)),
		)
	)?.fields.find(({ name }) => erNameKey(name) === erNameKey(field.name));

/**
 * Removes key marks from data types and gives saved columns their type back, unless the user asked
 * for another one. A request that Studio cannot read in full may have, so there only marks go.
 */
export function correctFieldTypes(
	spec: ErDocument,
	saved: ErDiagram | undefined,
	userMessages: readonly string[],
): { readonly spec: ErDocument; readonly issues: BuildIssue[] } {
	const diagram = normalizeEr(spec);
	const request = userMessages.at(-1) ?? "";
	let readsRequest: boolean | undefined;
	const keepsTypes = () =>
		(readsRequest ??= !DRAWS_ANEW.test(request) && !readRequest(userMessages, diagram).asksForMore);
	const corrected: string[] = [];
	const cleanType = ({ name, type }: ErField) =>
		type === undefined || writesType(userMessages, name, type)
			? type
			: withoutKeyMarks(type) || undefined;

	const entities = spec.entities.map((authored, index) => {
		const entity = diagram.entities[index];
		if (!entity) return authored;
		const fields = authored.fields.map((authoredField, position) => {
			const field = entity.fields[position];
			if (!field) return authoredField;
			const before = savedField(saved, entity, field);
			const [sent, earlier] = [cleanType(field), before && cleanType(before)];
			const isOnlyMarks = field.type !== undefined && sent === undefined;
			const isKept =
				before &&
				sent !== earlier &&
				(isOnlyMarks || (keepsTypes() && !mayChangeType(request, field.name, sent)));
			const type = isKept ? earlier : sent;
			if (type === field.type) return authoredField;
			corrected.push(
				`${erEntityName(entity)}.${field.name} ${type ? `has type ${type}` : "has no type"}`,
			);
			const { type: _type, ...rest } = field;
			const flags = sent === field.type ? {} : flagsMarked(field, before, request);
			return { ...rest, ...(type ? { type } : {}), ...flags };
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
						message: "Your call had data types that the user did not ask for.",
						hint: `Final types: ${corrected.join("; ")}. Key marks belong in pk, fk and unique, not in type.`,
					},
				],
			};
}
