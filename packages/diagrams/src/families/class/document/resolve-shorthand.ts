import { Predicate } from "effect";

import {
	CLASS_RELATIONSHIP_KINDS,
	type ClassRelationshipKind,
	type ClassVisibility,
} from "./class-schemas";

const VISIBILITY_WORDS: Readonly<Record<string, ClassVisibility>> = {
	"+": "public",
	"-": "private",
	"#": "protected",
	"~": "package",
	public: "public",
	private: "private",
	protected: "protected",
	package: "package",
	internal: "package",
};

type Modifiers = { visibility?: ClassVisibility; static?: true; abstract?: true };

/** Leading `+`, `public`, `static`, `abstract` and trailing `{static}`, `{abstract}` or `$`, `*`. */
function stripModifiers(line: string): { rest: string; modifiers: Modifiers } {
	let rest = line.trim();
	const modifiers: Modifiers = {};
	for (;;) {
		const symbol = /^([+\-#~])\s*/u.exec(rest);
		if (symbol && !modifiers.visibility) {
			modifiers.visibility = VISIBILITY_WORDS[symbol[1]!]!;
			rest = rest.slice(symbol[0].length);
			continue;
		}
		const word = /^(public|private|protected|package|internal|static|abstract)\s+/iu.exec(rest);
		if (!word) break;
		const key = word[1]!.toLowerCase();
		if (key === "static") modifiers.static = true;
		else if (key === "abstract") modifiers.abstract = true;
		else modifiers.visibility = VISIBILITY_WORDS[key]!;
		rest = rest.slice(word[0].length);
	}
	for (;;) {
		const mark = /\s*(?:\{(static|abstract)\}|([$*]))$/iu.exec(rest);
		if (!mark || mark.index === 0) break;
		const key = (mark[1] ?? mark[2])!.toLowerCase();
		if (key === "static" || key === "$") modifiers.static = true;
		else modifiers.abstract = true;
		rest = rest.slice(0, mark.index);
	}
	return { rest: rest.trim(), modifiers };
}

/** `name: Type`, or a bare name. */
function nameAndType(text: string): { name: string; type?: string } {
	const colon = text.indexOf(":");
	if (colon < 0) return { name: text.trim() };
	const [name, type] = [text.slice(0, colon).trim(), text.slice(colon + 1).trim()];
	return { name: name || text.trim(), ...(name && type ? { type } : {}) };
}

/** The index of the `)` that closes the `(` at `open`, or -1 when none does. */
function matchingParenthesis(text: string, open: number): number {
	if (open < 0) return -1;
	let depth = 0;
	for (let index = open; index < text.length; index += 1) {
		if (text[index] === "(") depth += 1;
		else if (text[index] === ")") {
			depth -= 1;
			if (depth === 0) return index;
		}
	}
	return -1;
}

/** Split on commas outside `<>`, `()` and `[]`, so `Map<K, V>` stays one parameter. */
function splitParameters(text: string): string[] {
	const parts: string[] = [];
	let depth = 0;
	let start = 0;
	// Indexes stay in UTF-16 units, as slice counts them, so wide characters split cleanly.
	for (let index = 0; index < text.length; index += 1) {
		const char = text[index]!;
		if ("<([{".includes(char)) depth += 1;
		else if (">)]}".includes(char)) depth = Math.max(0, depth - 1);
		else if (char === "," && depth === 0) {
			parts.push(text.slice(start, index));
			start = index + 1;
		}
	}
	parts.push(text.slice(start));
	return parts.map((part) => part.trim()).filter(Boolean);
}

/** Read a parameter written on one line: `"ctx: Canvas"`, or a bare name. */
export function parseClassParameterShorthand(text: string): { name: string; type?: string } {
	return nameAndType(text);
}

/**
 * Read an attribute written on one line, as UML draws it: `"- radius: double"`,
 * `"+ count: int {static}"`, `"# id: UUID"`, `"RED"` (an enum value). A
 * leading `+`, `-`, `#`, `~` or visibility word sets the visibility, and
 * `static` (or `{static}`, `$`) marks a class-wide one.
 */
export function parseClassAttributeShorthand(line: string): {
	name: string;
	type?: string;
	visibility?: ClassVisibility;
	static?: true;
} {
	const { rest, modifiers } = stripModifiers(line);
	const { visibility, static: isStatic } = modifiers;
	return {
		...nameAndType(rest),
		...(visibility ? { visibility } : {}),
		...(isStatic ? { static: true as const } : {}),
	};
}

/**
 * Read a method written on one line: `"+ area(): double"`,
 * `"+ draw(ctx: Canvas, scale: double): void {abstract}"`, `"# notify()"`,
 * `"+ of(x: int): Point {static}"`. Parameters are `name: Type`.
 */
export function parseClassMethodShorthand(line: string): {
	name: string;
	params: { name: string; type?: string }[];
	returns?: string;
	visibility?: ClassVisibility;
	static?: true;
	abstract?: true;
} {
	const { rest, modifiers } = stripModifiers(line);
	const open = rest.indexOf("(");
	const close = matchingParenthesis(rest, open);
	const flags = {
		...(modifiers.visibility ? { visibility: modifiers.visibility } : {}),
		...(modifiers.static ? { static: true as const } : {}),
		...(modifiers.abstract ? { abstract: true as const } : {}),
	};
	if (open < 0 || close < open) {
		const { name, type } = nameAndType(rest);
		return { name, params: [], ...(type ? { returns: type } : {}), ...flags };
	}
	const returns = rest
		.slice(close + 1)
		.replace(/^\s*:\s*/u, "")
		.trim();
	return {
		name: rest.slice(0, open).trim() || rest,
		params: splitParameters(rest.slice(open + 1, close)).map(nameAndType),
		...(returns ? { returns } : {}),
		...flags,
	};
}

const KIND_ALIASES: Readonly<Record<string, ClassRelationshipKind>> = {
	extends: "inheritance",
	inherits: "inheritance",
	generalization: "inheritance",
	"is-a": "inheritance",
	implements: "realization",
	realizes: "realization",
	"interface-realization": "realization",
	composes: "composition",
	"composed-of": "composition",
	aggregates: "aggregation",
	"uses-a": "dependency",
	uses: "dependency",
	depends: "dependency",
	"depends-on": "dependency",
	associates: "association",
};

/** A relationship kind as written, read as one of the six, or kept as given when it is none. */
function resolveClassRelationshipKind(value: unknown): unknown {
	if (typeof value !== "string") return value;
	const key = value
		.trim()
		.toLowerCase()
		.replace(/[\s_]+/gu, "-");
	if ((CLASS_RELATIONSHIP_KINDS as readonly string[]).includes(key)) return key;
	return KIND_ALIASES[key] ?? value;
}

const MULTIPLICITY_ALIASES: Readonly<Record<string, string>> = {
	one: "1",
	"exactly-one": "1",
	"zero-or-one": "0..1",
	optional: "0..1",
	many: "*",
	n: "*",
	m: "*",
	"zero-or-many": "0..*",
	"zero-or-more": "0..*",
	"one-or-many": "1..*",
	"one-or-more": "1..*",
};

/** A multiplicity as written: words (`many`, `one or more`) and `n` bounds read as UML's. */
export function resolveClassMultiplicity(value: unknown): unknown {
	if (typeof value === "number" && Number.isInteger(value) && value >= 0) return String(value);
	if (typeof value !== "string") return value;
	const trimmed = value.trim();
	const word = MULTIPLICITY_ALIASES[trimmed.toLowerCase().replace(/[\s_]+/gu, "-")];
	if (word) return word;
	return trimmed.replace(/\s*\.\.\s*/gu, "..").replace(/(^|\.\.)[nm]$/iu, "$1*");
}

/**
 * Resolve the shapes models write for a class diagram before it is decoded:
 * members on one line (`"- radius: double"`, `"+ area(): double"`), parameters
 * as `"name: Type"`, an enum's `values`, visibility symbols, kind aliases
 * (`extends`, `implements`), `source`/`target` for `from`/`to`, and
 * multiplicity words (`many`, `0..n`). Anything else keeps its value, so
 * decoding still reports it.
 */
export function resolveClassShorthand(input: unknown): unknown {
	if (!Predicate.isObject(input)) return input;
	const visibility = (value: unknown) =>
		typeof value === "string" ? (VISIBILITY_WORDS[value.trim().toLowerCase()] ?? value) : value;
	const member = (value: unknown, method: boolean) => {
		if (typeof value === "string")
			return method ? parseClassMethodShorthand(value) : parseClassAttributeShorthand(value);
		if (!Predicate.isObject(value)) return value;
		const resolved: Record<string, unknown> = { ...value };
		if (resolved["visibility"] !== undefined)
			resolved["visibility"] = visibility(resolved["visibility"]);
		if (method) {
			if (resolved["returns"] === undefined && resolved["returnType"] !== undefined) {
				resolved["returns"] = resolved["returnType"];
				delete resolved["returnType"];
			}
			const params = resolved["params"] ?? resolved["parameters"];
			delete resolved["parameters"];
			if (typeof params === "string") resolved["params"] = splitParameters(params).map(nameAndType);
			else if (Array.isArray(params))
				resolved["params"] = params.map((param) =>
					typeof param === "string" ? nameAndType(param) : param,
				);
		}
		return resolved;
	};
	const classes = Array.isArray(input["classes"])
		? input["classes"].map((node) => {
				if (!Predicate.isObject(node)) return node;
				const { values, ...rest } = node;
				const attributes = Array.isArray(rest["attributes"])
					? rest["attributes"]
					: Array.isArray(values)
						? values
						: rest["attributes"];
				return {
					...rest,
					...(rest["kind"] === undefined && Array.isArray(values) ? { kind: "enum" } : {}),
					...(Array.isArray(attributes)
						? { attributes: attributes.map((value) => member(value, false)) }
						: attributes === undefined
							? {}
							: { attributes }),
					...(Array.isArray(rest["methods"])
						? { methods: rest["methods"].map((value) => member(value, true)) }
						: {}),
					...(typeof rest["kind"] === "string"
						? {
								kind:
									rest["kind"].trim().toLowerCase() === "enumeration"
										? "enum"
										: rest["kind"].trim().toLowerCase(),
							}
						: {}),
				};
			})
		: input["classes"];
	const relationships = Array.isArray(input["relationships"])
		? input["relationships"].map((relationship) => {
				if (!Predicate.isObject(relationship)) return relationship;
				const { source, target, type, ...rest } = relationship;
				const resolved: Record<string, unknown> = {
					...rest,
					from: rest["from"] ?? source,
					to: rest["to"] ?? target,
					kind: resolveClassRelationshipKind(rest["kind"] ?? type),
				};
				for (const key of ["fromMultiplicity", "toMultiplicity"])
					if (resolved[key] !== undefined) resolved[key] = resolveClassMultiplicity(resolved[key]);
				for (const key of ["from", "to", "kind"])
					if (resolved[key] === undefined) delete resolved[key];
				return resolved;
			})
		: input["relationships"];
	return {
		...input,
		...(classes === undefined ? {} : { classes }),
		...(relationships === undefined ? {} : { relationships }),
	};
}
