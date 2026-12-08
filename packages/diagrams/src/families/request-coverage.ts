import { Predicate } from "effect";

export interface CoverageIssue<Code extends string = string> {
	readonly code: Code;
	readonly message: string;
}

export const STOP_WORDS = new Set(
	"a an the of to and or in on at for with by from into onto its it is are be been was were this that these those our your their his her my we us then also as".split(
		" ",
	),
);

export function words(value: string): string[] {
	return value
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/gu, "")
		.split(/[^a-z0-9]+/u)
		.filter(Boolean);
}

export function stem(word: string): string {
	let result = word;
	if (result.length > 4 && result.endsWith("ies")) result = `${result.slice(0, -3)}y`;
	else if (result.length > 4 && /(?:ss|sh|ch|x|z)es$/u.test(result)) result = result.slice(0, -2);
	else if (result.length > 3 && result.endsWith("s") && !result.endsWith("ss"))
		result = result.slice(0, -1);
	if (result.length > 5 && result.endsWith("ing")) result = result.slice(0, -3);
	else if (result.length > 4 && result.endsWith("ed")) result = result.slice(0, -2);
	if (result.length > 3 && result.endsWith("e")) result = result.slice(0, -1);
	return result;
}

const SPELLED_OUT: Readonly<Record<string, string>> = { db: "database" };

export const stemWord = (word: string) => stem(SPELLED_OUT[word] ?? word);

export function stems(value: string): string[] {
	return words(value)
		.filter((word) => !STOP_WORDS.has(word))
		.map(stemWord);
}

export const normalized = (value: string) => words(value).join(" ");

export function holds(shown: ReadonlySet<string>, word: string): boolean {
	if (shown.has(word)) return true;
	return (
		word.length >= 3 &&
		[...shown].some(
			(other) => other.length >= 3 && (other.startsWith(word) || word.startsWith(other)),
		)
	);
}

export function diagramText(diagram: { readonly type: string }): string {
	const skip = new Set([
		"id",
		"source",
		"target",
		"from",
		"to",
		"parent",
		"group",
		"lane",
		"type",
		"kind",
		"shape",
		"slug",
		"manager",
		"style",
		"layout",
		"visibility",
	]);
	const out: string[] = [];
	const visit = (node: unknown) => {
		if (typeof node === "string") out.push(node);
		else if (Array.isArray(node)) node.forEach(visit);
		else if (Predicate.isObject(node)) {
			for (const [key, child] of Object.entries(node)) if (!skip.has(key)) visit(child);
		}
	};
	visit(diagram);
	return normalized(out.join(" \n "));
}

export function listed(values: readonly string[]): string {
	return values.length < 2
		? values.join("")
		: `${values.slice(0, -1).join(", ")} and ${values.at(-1)}`;
}

export const quoteList = (values: readonly string[]) => listed(values.map((value) => `"${value}"`));

export function keepsLabels<T>(
	original: readonly T[],
	repaired: readonly T[],
	label: (entry: T) => string,
): boolean {
	const after = new Set(repaired.map(label));
	return original.every((entry) => after.has(label(entry)));
}

export function keepsMembers<T>(
	original: readonly T[],
	repaired: readonly T[],
	label: (entry: T) => string,
	members: (entry: T) => readonly { readonly name: string }[],
): boolean {
	const membersOf = (entries: readonly T[]) =>
		new Map(
			entries.map((entry) => [
				label(entry),
				new Set(members(entry).map((member) => member.name.toLowerCase())),
			]),
		);
	const after = membersOf(repaired);
	return [...membersOf(original)].every(([name, fields]) =>
		[...fields].every((field) => after.get(name)?.has(field) === true),
	);
}

export function linkLabel(
	names: ReadonlyMap<string, string>,
	from: string,
	to: string,
	kind = "",
): string {
	const end = (value: string) => {
		const id = value.split(".")[0] ?? "";
		return names.get(id) ?? normalized(id);
	};
	return `${end(from)} → ${end(to)} ${kind}`;
}

export function keepsLinks(
	original: readonly string[],
	repaired: readonly string[],
	removable: ReadonlySet<string> = new Set(),
): boolean {
	const after = new Set(repaired);
	return original.every((link) => after.has(link) || removable.has(link));
}

/** Must hold a letter, so `"1" o-- "*"` (class multiplicities) quotes nothing. */
const QUOTED = /["“]([^"”\s{}();=<>][^"”\n{}();=<>]{0,78}[^"”\s{}();=<>])["”]/gu;

const LEAVES_OUT =
	/\b(?:no|not|never|none|nor|without|avoid|omit|omits|omitted|exclude|excludes|excluding|remove|removes|removed|hide|hides|hidden|drop|drops|except|unless|instead|rather|don't|doesn't|isn't|aren't|won't|shouldn't|mustn't)\b/iu;

/** Group 1 is the text replaced. */
const REPLACES =
	/\b(?:rename|replace|change|swap|relabel)\b(?:\s+[^\s"“”]+){0,8}?\s+["“]([^"”\n]+)["”]\s+(?:to|with|into|for)\s+["“][^"”\n]+["”]/giu;
const REPLACES_NEXT =
	/\s*(?:,\s*)?(?:and\s+)?["“]([^"”\n]+)["”]\s+(?:to|with|into|for)\s+["“][^"”\n]+["”]/uy;

function replacedQuotes(clause: string): Set<string> {
	const replaced = new Set<string>();
	for (const match of clause.matchAll(REPLACES)) {
		replaced.add(match[1]?.trim() ?? "");
		REPLACES_NEXT.lastIndex = match.index + match[0].length;
		for (let next = REPLACES_NEXT.exec(clause); next; next = REPLACES_NEXT.exec(clause)) {
			replaced.add(next[1]?.trim() ?? "");
		}
	}
	return replaced;
}

function requiredQuotes(request: string): string[] {
	return request.split(/[.;!?\n]+/u).flatMap((clause) => {
		const quotes = [...clause.matchAll(QUOTED)].map((match) => match[1]?.trim() ?? "");
		if (quotes.length === 0 || LEAVES_OUT.test(clause.replace(QUOTED, " "))) return [];
		const replaced = replacedQuotes(clause);
		return quotes.filter((quote) => /\p{L}/u.test(quote) && !replaced.has(quote));
	});
}

export function quotedTextIssues(
	request: string,
	diagram: { readonly type: string },
): CoverageIssue<"quoted_text_missing">[] {
	const shown = ` ${diagramText(diagram)} `;
	const missing = requiredQuotes(request).filter(
		(quote) => !shown.includes(` ${normalized(quote)} `),
	);
	return missing.length === 0
		? []
		: [
				{
					code: "quoted_text_missing",
					message: `The request quotes ${quoteList([...new Set(missing)])}, but the diagram does not show ${missing.length === 1 ? "it" : "them"}. Use each quoted text exactly, on the element it belongs to.`,
				},
			];
}
