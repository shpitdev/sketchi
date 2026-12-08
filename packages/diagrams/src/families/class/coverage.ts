import {
	type CoverageIssue,
	holds,
	keepsLabels,
	keepsLinks,
	keepsMembers,
	linkLabel,
	listed,
	normalized,
	stems,
} from "../request-coverage";
import type { ClassDiagram, ClassNode, ClassRelationship } from "./document/class-schemas";

/** What a class diagram can miss of the classes, fields and relationships its request declares. */
type ClassCoverageCode =
	| "class_missing"
	| "class_field_missing"
	| "class_link_missing"
	| "class_generalization_missing"
	| "class_relationship_unstated"
	| "class_whole_part_unstated";

interface DeclaredField {
	readonly name: string;
	readonly type: string;
}

interface DeclaredClass {
	readonly name: string;
	readonly parents: readonly string[];
	readonly fields: readonly DeclaredField[];
	/** Every identifier in the declaration, members and bodies included. */
	readonly mentions: ReadonlySet<string>;
}

const DECLARATION =
	/\b(?:(?:public|private|protected|internal|abstract|export|final|sealed|static|data|open)\s+)*(class|interface|enum|record)\s+([A-Za-z_]\w*)(?:\s*<[^<>{}]*(?:<[^<>{}]*>[^<>{}]*)*>)?((?:\s+(?:extends|implements)\s+[\w.<>~]+(?:\s*,\s*[\w.<>~]+)*)*)\s*(?::\s*[\w.<>~,\s]+?)?\s*\{/gu;

/** The text between a "{" and its matching "}", and its top level without nested bodies. */
function braceBody(source: string, open: number): { readonly all: string; readonly top: string } {
	let depth = 0;
	let top = "";
	for (let index = open; index < source.length; index += 1) {
		const character = source[index];
		if (character === "{") {
			depth += 1;
			if (depth === 1) continue;
		} else if (character === "}") {
			depth -= 1;
			if (depth === 0) return { all: source.slice(open + 1, index), top };
		}
		if (depth === 1) top += character;
	}
	return { all: source.slice(open + 1), top };
}

const FIELD_MODIFIERS =
	/^(?:(?:public|private|protected|internal|static|final|readonly|const|volatile|transient|override|val|var|let|required|late)\s+)+/u;

function declaredField(statement: string): DeclaredField | undefined {
	let value = statement
		.replace(/^\s*(?:@\w+(?:\([^)]*\))?\s*)+/u, "")
		.replace(/=.*$/su, "")
		.trim();
	if (!value || value.includes("(") || value.startsWith("<<") || /^(?:return|case)\b/u.test(value))
		return undefined;
	value = value
		.replace(/^[+\-#~]\s*/u, "")
		.replace(FIELD_MODIFIERS, "")
		.replace(/~([^~]+)~/gu, "<$1>")
		.trim();
	const colon = value.indexOf(":");
	if (colon > 0) {
		const name = value.slice(0, colon).replace(/[?!]$/u, "").trim();
		return /^[A-Za-z_]\w*$/u.test(name) ? { name, type: value.slice(colon + 1).trim() } : undefined;
	}
	// Join a generic's arguments, so "Map<String, Room> rooms" keeps its type whole.
	const joined = value.replace(/<[^<>]*(?:<[^<>]*>[^<>]*)*>/gu, (generic) =>
		generic.replace(/\s+/gu, ""),
	);
	const tokens = joined.split(/\s+/u).filter(Boolean);
	const name = tokens.at(-1)?.replace(/[?!]$/u, "") ?? "";
	if (!/^[A-Za-z_]\w*$/u.test(name) || tokens.length > 3) return undefined;
	return { name, type: tokens.slice(0, -1).join(" ") };
}

function declaredClasses(request: string): DeclaredClass[] {
	return [...request.matchAll(DECLARATION)].flatMap((match) => {
		const [whole, kind, name] = match;
		if (!name || !kind) return [];
		const body = braceBody(request, (match.index ?? 0) + whole.length - 1);
		const parents = [...(match[3] ?? "").matchAll(/[A-Za-z_]\w*/gu)]
			.map((entry) => entry[0])
			.filter((word) => word !== "extends" && word !== "implements");
		const fields =
			kind === "enum"
				? []
				: body.top
						.split(/[;\n]/u)
						.map(declaredField)
						.filter((field): field is DeclaredField => field !== undefined);
		const mentions = new Set(
			[...`${match[3] ?? ""} ${body.all}`.matchAll(/[A-Za-z_]\w*/gu)].map((entry) => entry[0]),
		);
		return [{ name, parents, fields, mentions }];
	});
}

const MERMAID_RELATION =
	/^\s*([A-Za-z_]\w*)\s*(?:"[^"]*"\s*)?(?:<\|--|--\|>|\*--|--\*|o--|--o|-->|<--|\.\.>|<\.\.|\.\.\|>|<\|\.\.|--|\.\.)\s*(?:"[^"]*"\s*)?([A-Za-z_]\w*)/gmu;

/** The request without its class declarations and their bodies: the prose around the code. */
function outsideDeclarations(request: string): string {
	let prose = "";
	let from = 0;
	for (const match of request.matchAll(DECLARATION)) {
		const start = match.index ?? 0;
		if (start < from) continue;
		const open = start + match[0].length - 1;
		prose += `${request.slice(from, start)}\n`;
		from = open + braceBody(request, open).all.length + 2;
	}
	return prose + request.slice(from);
}

/** Clauses of the prose, for whole-part statements such as "a library is composed of its branches". */
function proseClauses(prose: string): string[][] {
	return prose
		.split(/[.;:\n]|,\s*(?:and|but|while)\s+/u)
		.map((clause) => stems(clause))
		.filter((clause) => clause.length > 0);
}

/** "WeatherStation" as the words of a sentence: "weather station". */
const nameStems = (name: string) => stems(name.replace(/([a-z0-9])([A-Z])/gu, "$1 $2"));

function classIssues(request: string, diagram: ClassDiagram): CoverageIssue<ClassCoverageCode>[] {
	const declared = declaredClasses(request);
	if (declared.length === 0) return [];
	const declaredNames = new Map(declared.map((entry) => [entry.name.toLowerCase(), entry]));
	const byName = new Map<string, ClassNode>();
	for (const entry of diagram.classes) {
		for (const key of [entry.id, entry.name ?? ""]) if (key) byName.set(key.toLowerCase(), entry);
	}
	const idOf = (name: string) => {
		const entry = byName.get(name.toLowerCase());
		return entry?.id;
	};
	const relationships = diagram.relationships;
	const ends = (relationship: ClassRelationship) => [
		relationship.from.split(".")[0] ?? "",
		relationship.to.split(".")[0] ?? "",
	];
	const related = (a: string, b: string) =>
		relationships.some((relationship) => {
			const [from, to] = ends(relationship);
			return (from === a && to === b) || (from === b && to === a);
		});
	const issues: CoverageIssue<ClassCoverageCode>[] = [];

	const missingClasses = declared.filter((entry) => idOf(entry.name) === undefined);
	if (missingClasses.length > 0) {
		issues.push({
			code: "class_missing",
			message: `The request declares ${listed(missingClasses.map((entry) => entry.name))}, but the diagram has no such class. Draw every declared class with its members.`,
		});
	}

	for (const entry of declared) {
		const id = idOf(entry.name);
		if (id === undefined) continue;
		const shown = byName.get(entry.name.toLowerCase());
		const attributes = new Set(
			(shown?.attributes ?? []).map((attribute) => attribute.name.toLowerCase()),
		);
		const missingFields = entry.fields.filter((field) => !attributes.has(field.name.toLowerCase()));
		if (missingFields.length > 0) {
			issues.push({
				code: "class_field_missing",
				message: `${entry.name} declares ${listed(missingFields.map((field) => field.name))}, but its box lists ${missingFields.length === 1 ? "no such attribute" : "none of them"}. Keep every declared field in its class's attributes, even when a relationship also draws it.`,
			});
		}
		for (const field of entry.fields) {
			const target = [...field.type.matchAll(/[A-Za-z_]\w*/gu)]
				.map((word) => declaredNames.get(word[0].toLowerCase()))
				.find((other) => other !== undefined && other.name !== entry.name);
			const targetId = target ? idOf(target.name) : undefined;
			if (target && targetId !== undefined && !related(id, targetId)) {
				issues.push({
					code: "class_link_missing",
					message: `${entry.name}.${field.name} is typed ${field.type}, but no relationship joins ${entry.name} and ${target.name}. Draw one from ${entry.name} to ${target.name} whose toRole is "${field.name}".`,
				});
			}
		}
		for (const parent of entry.parents) {
			const parentId = idOf(parent);
			if (parentId === undefined || !declaredNames.has(parent.toLowerCase())) continue;
			const drawn = relationships.some((relationship) => {
				const [from, to] = ends(relationship);
				return (
					from === id &&
					to === parentId &&
					(relationship.kind === "inheritance" || relationship.kind === "realization")
				);
			});
			if (!drawn) {
				issues.push({
					code: "class_generalization_missing",
					message: `${entry.name} extends or implements ${parent}, but the diagram draws no inheritance or realization from ${entry.name} to ${parent}.`,
				});
			}
		}
	}

	for (const { relationship, names } of unstatedRelationships(request, diagram)) {
		issues.push({
			code: "class_relationship_unstated",
			message: `The diagram draws a ${relationship.kind} between ${names[0]} and ${names[1]}, but nothing in the request relates them: no field, signature, body or sentence names both. Remove it.`,
		});
	}
	for (const { names } of unstatedWholeParts(request, diagram)) {
		issues.push({
			code: "class_whole_part_unstated",
			message: `The diagram draws ${names[0]}–${names[1]} as a composition, but the request never calls that pair composed or part of the other. Draw it as an association, keeping its multiplicities and roles.`,
		});
	}
	return issues;
}

/** A sentence that makes one thing part of another: "is composed of", "aggregates", "made of", "owns". */
const WHOLE_PART =
	/\b(?:compos\w*|aggregat\w*|made (?:up )?of|consists? of|comprised? of|part of|owns?|owned by)\b/iu;
const MERMAID_WHOLE_PART =
	/^\s*([A-Za-z_]\w*)\s*(?:"[^"]*"\s*)?(?:\*--|--\*|o--|--o)\s*(?:"[^"]*"\s*)?([A-Za-z_]\w*)/gmu;

/**
 * Compositions between declared classes that the request supports as a relationship but never
 * states as whole and part: a field typed with another class is an association unless a
 * sentence calls the pair composed.
 */
function unstatedWholeParts(
	request: string,
	diagram: ClassDiagram,
): { readonly relationship: ClassRelationship; readonly names: readonly [string, string] }[] {
	const declaredNames = new Map(
		declaredClasses(request).map((entry) => [entry.name.toLowerCase(), entry]),
	);
	if (declaredNames.size === 0) return [];
	const sentences = outsideDeclarations(request)
		.split(/[.;\n]+/u)
		.filter((sentence) => WHOLE_PART.test(sentence))
		.map((sentence) => stems(sentence));
	const mermaid = [...request.matchAll(MERMAID_WHOLE_PART)].map((match) =>
		[match[1] ?? "", match[2] ?? ""].map((name) => name.toLowerCase()),
	);
	const unstated = new Set(
		unstatedRelationships(request, diagram).map(({ relationship }) => relationship),
	);
	const nameOfId = new Map(diagram.classes.map((entry) => [entry.id, entry]));
	return diagram.relationships.flatMap((relationship) => {
		const kind = relationship.kind;
		// An aggregation of a collection field reads as a loose whole; a composition claims ownership.
		if (kind !== "composition" || unstated.has(relationship)) return [];
		const ends = [relationship.from, relationship.to].map((end) => end.split(".")[0] ?? "");
		const [a, b] = ends.map((end) =>
			declaredNames.get((nameOfId.get(end)?.name ?? end).toLowerCase()),
		);
		if (!a || !b || a === b) return [];
		const stated =
			sentences.some((sentence) =>
				[a.name, b.name].every((name) =>
					nameStems(name).every((word) => holds(new Set(sentence), word)),
				),
			) ||
			mermaid.some(
				([left, right]) =>
					(left === a.name.toLowerCase() && right === b.name.toLowerCase()) ||
					(left === b.name.toLowerCase() && right === a.name.toLowerCase()),
			);
		return stated ? [] : [{ relationship, names: [a.name, b.name] as const }];
	});
}

/** Relationships between declared classes that no member, signature, body or sentence supports. */
function unstatedRelationships(
	request: string,
	diagram: ClassDiagram,
): { readonly relationship: ClassRelationship; readonly names: readonly [string, string] }[] {
	const declaredNames = new Map(
		declaredClasses(request).map((entry) => [entry.name.toLowerCase(), entry]),
	);
	if (declaredNames.size === 0) return [];
	const clauses = proseClauses(outsideDeclarations(request));
	const mermaidPairs = [...request.matchAll(MERMAID_RELATION)].map((match) =>
		[match[1] ?? "", match[2] ?? ""].map((name) => name.toLowerCase()),
	);
	const nameOfId = new Map(diagram.classes.map((entry) => [entry.id, entry]));
	return diagram.relationships.flatMap((relationship) => {
		const ends = [relationship.from, relationship.to].map((end) => end.split(".")[0] ?? "");
		if (!ends[0] || !ends[1] || ends[0] === ends[1]) return [];
		const [a, b] = ends.map((end) =>
			declaredNames.get((nameOfId.get(end)?.name ?? end).toLowerCase()),
		);
		if (!a || !b) return [];
		const supported =
			a.mentions.has(b.name) ||
			b.mentions.has(a.name) ||
			a.parents.includes(b.name) ||
			b.parents.includes(a.name) ||
			mermaidPairs.some(
				([left, right]) =>
					(left === a.name.toLowerCase() && right === b.name.toLowerCase()) ||
					(left === b.name.toLowerCase() && right === a.name.toLowerCase()),
			) ||
			clauses.some((clause) =>
				[a.name, b.name].every((name) => nameStems(name).every((word) => clause.includes(word))),
			);
		return supported ? [] : [{ relationship, names: [a.name, b.name] as const }];
	});
}

const classLabel = (entry: ClassNode) => normalized(entry.name || entry.id);

function relationshipLinks(
	diagram: ClassDiagram,
	relationships: readonly ClassRelationship[] = diagram.relationships,
): string[] {
	const names = new Map(diagram.classes.map((entry) => [entry.id, classLabel(entry)]));
	return relationships.map((relationship) =>
		linkLabel(names, relationship.from, relationship.to, relationship.kind),
	);
}

/**
 * Whether a repair keeps every class with its fields, and every relationship except one the
 * check found unstated.
 */
function keepsClassStructure(
	request: string,
	original: ClassDiagram,
	repaired: ClassDiagram,
): boolean {
	const unstated = new Set(
		relationshipLinks(
			original,
			[...unstatedRelationships(request, original), ...unstatedWholeParts(request, original)].map(
				({ relationship }) => relationship,
			),
		),
	);
	return (
		keepsLabels(original.classes, repaired.classes, classLabel) &&
		keepsMembers(original.classes, repaired.classes, classLabel, (entry) => entry.attributes) &&
		keepsLinks(relationshipLinks(original), relationshipLinks(repaired), unstated)
	);
}

export const classCoverage = { check: classIssues, keeps: keepsClassStructure };
