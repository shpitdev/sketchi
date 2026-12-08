import { Schema, Array as Arr, Option, Result } from "effect";

import {
	ClassDiagram,
	type ClassNode,
	type ClassRelationship,
	ClassValidationIssue,
	classNodeKind,
	classNodeName,
	hasClassEnds,
	isClassGeneralization,
} from "./class-schemas";
import { classAttributeText, classMethodText } from "./member-text";

/** Larger models stop reading as one diagram; split them by package instead. */
const CLASS_MAX_CLASSES = 30;
const CLASS_MAX_MEMBERS_PER_CLASS = 30;
const CLASS_MAX_MEMBERS = 300;
const CLASS_MAX_RELATIONSHIPS = 60;
/** Names stay on one line, so their box grows to fit them. */
const CLASS_MAX_NAME_LENGTH = 64;
/** A whole member as drawn, such as `+ area(scale: double): double`. */
const CLASS_MAX_MEMBER_LENGTH = 96;
const CLASS_MAX_ISSUES = 20;

/** The key two class or member names compare by: trimmed, ignoring case. */
function classNameKey(name: string): string {
	return name.trim().toLowerCase();
}

/** `1`, `0..1`, `*`, `1..*`, `2..4`: a bound, or a range from a lower bound to a higher one. */
const MULTIPLICITY = /^(\d+|\*)(?:\.\.(\d+|\*))?$/u;

/** Whether a multiplicity reads as UML writes one, its lower bound no higher than its upper. */
function isClassMultiplicity(value: string): boolean {
	const match = MULTIPLICITY.exec(value.trim());
	if (!match) return false;
	const [, lower, upper] = match;
	if (upper === undefined) return true;
	if (lower === "*") return false;
	return upper === "*" || Number(lower) <= Number(upper);
}

interface ValidationSheet {
	readonly issues: ClassValidationIssue[];
	readonly classes: Map<string, ClassNode>;
	readonly names: Map<string, string>;
	readonly relationshipIds: Set<string>;
	readonly generalizations: Map<string, string[]>;
	readonly pairs: Set<string>;
}

function getClassValidationIssues(diagram: ClassDiagram): ClassValidationIssue[] {
	const sheet: ValidationSheet = {
		issues: [],
		classes: new Map(),
		names: new Map(),
		relationshipIds: new Set(),
		generalizations: new Map(),
		pairs: new Set(),
	};
	sizeIssues(sheet, diagram);
	diagram.classes.forEach((node, index) => classIssues(sheet, node, index));
	diagram.relationships.forEach((relationship, index) =>
		relationshipIssues(sheet, relationship, index),
	);
	inheritanceCycleIssues(sheet);
	return sheet.issues.slice(0, CLASS_MAX_ISSUES);
}

function sizeIssues({ issues }: ValidationSheet, diagram: ClassDiagram): void {
	const memberCount = diagram.classes.reduce(
		(sum, node) => sum + node.attributes.length + node.methods.length,
		0,
	);
	if (diagram.classes.length > CLASS_MAX_CLASSES) {
		issues.push({
			code: "class_too_large",
			path: "classes",
			message: `The diagram has ${diagram.classes.length} classes; the supported maximum is ${CLASS_MAX_CLASSES}.`,
			hint: "Split the model into diagrams by package, or leave out minor classes.",
		});
	}
	if (memberCount > CLASS_MAX_MEMBERS) {
		issues.push({
			code: "class_too_large",
			path: "classes",
			message: `The diagram has ${memberCount} members; the supported maximum is ${CLASS_MAX_MEMBERS}.`,
			hint: "Keep the members the request names, or split the model by package.",
		});
	}
	if (diagram.relationships.length > CLASS_MAX_RELATIONSHIPS) {
		issues.push({
			code: "class_too_large",
			path: "relationships",
			message: `The diagram has ${diagram.relationships.length} relationships; the supported maximum is ${CLASS_MAX_RELATIONSHIPS}.`,
			hint: "Split the model into diagrams by package.",
		});
	}
}

function classIssues(sheet: ValidationSheet, node: ClassNode, index: number): void {
	const { issues, classes, names } = sheet;
	const path = `classes.[${index}]`;
	if (/[:\s]/u.test(node.id)) {
		issues.push({
			code: "invalid_class_id",
			path: `${path}.id`,
			message: `Class id "${node.id}" contains a colon or a space.`,
			hint: "Use letters, digits, dots, hyphens or underscores in class ids, and put the shown name in name.",
		});
	}
	if (classes.has(node.id)) {
		issues.push({
			code: "duplicate_class_id",
			path: `${path}.id`,
			message: `Class id "${node.id}" is used more than once.`,
			hint: "Give every class a unique id.",
		});
	}
	classes.set(node.id, node);
	const name = classNodeName(node);
	const namePath = node.name === undefined ? `${path}.id` : `${path}.name`;
	const named = names.get(classNameKey(name));
	if (named !== undefined && named !== node.id) {
		issues.push({
			code: "duplicate_class_name",
			path: namePath,
			message: `Classes "${named}" and "${node.id}" are both named "${name}".`,
			hint: "Give every class a distinct name, or merge the two.",
		});
	}
	names.set(classNameKey(name), node.id);
	for (const [key, text, limit] of [
		["name", name, CLASS_MAX_NAME_LENGTH],
		["stereotype", node.stereotype, CLASS_MAX_NAME_LENGTH],
	] as const) {
		if (text === undefined || (text.length <= limit && !/\n/u.test(text))) continue;
		issues.push({
			code: "class_text_too_long",
			path: key === "name" ? namePath : `${path}.stereotype`,
			message: `The ${key} of "${node.id}" is longer than ${limit} characters or spans lines.`,
			hint: `Write the ${key} on one line of at most ${limit} characters.`,
		});
	}
	const members = node.attributes.length + node.methods.length;
	if (members > CLASS_MAX_MEMBERS_PER_CLASS) {
		issues.push({
			code: "class_too_large",
			path,
			message: `Class "${node.id}" has ${members} members; the supported maximum is ${CLASS_MAX_MEMBERS_PER_CLASS}.`,
			hint: "Keep the members the request names.",
		});
	}
	memberIssues(sheet, node, path);
}

function memberIssues({ issues }: ValidationSheet, node: ClassNode, path: string): void {
	const seen = new Set<string>();
	const member = (key: "attributes" | "methods", memberIndex: number, text: string, id: string) => {
		const memberPath = `${path}.${key}.[${memberIndex}]`;
		if (seen.has(id)) {
			issues.push({
				code: "duplicate_member",
				path: memberPath,
				message: `Class "${node.id}" lists ${key === "attributes" ? "attribute" : "method"} "${text}" more than once.`,
				hint: "List each member once; overloads differ in their parameters.",
			});
		}
		seen.add(id);
		if (text.length > CLASS_MAX_MEMBER_LENGTH || /\n/u.test(text)) {
			issues.push({
				code: "class_text_too_long",
				path: memberPath,
				message: `Member "${text}" of "${node.id}" is longer than ${CLASS_MAX_MEMBER_LENGTH} characters or spans lines.`,
				hint: `Write each member on one line of at most ${CLASS_MAX_MEMBER_LENGTH} characters.`,
			});
		}
	};
	node.attributes.forEach((attribute, at) =>
		member("attributes", at, classAttributeText(attribute), `a:${classNameKey(attribute.name)}`),
	);
	node.methods.forEach((method, at) =>
		member(
			"methods",
			at,
			classMethodText(method),
			`m:${classNameKey(method.name)}(${method.params.map((param) => classNameKey(param.type ?? param.name)).join(",")})`,
		),
	);
}

function relationshipIssues(
	sheet: ValidationSheet,
	relationship: ClassRelationship,
	index: number,
): void {
	const { issues, classes, relationshipIds } = sheet;
	const path = `relationships.[${index}]`;
	if (relationshipIds.has(relationship.id)) {
		issues.push({
			code: "duplicate_relationship_id",
			path: `${path}.id`,
			message: `Relationship id "${relationship.id}" is used more than once.`,
			hint: "Give every relationship a unique id, or omit ids to generate them.",
		});
	}
	relationshipIds.add(relationship.id);
	const ends = (["from", "to"] as const).map((key) => {
		const node = classes.get(relationship[key].trim());
		if (!node) {
			issues.push({
				code: "missing_relationship_class",
				path: `${path}.${key}`,
				message: `Relationship "${relationship.id}" ${key === "from" ? "starts" : "ends"} at "${relationship[key]}", which is not a class.`,
				hint: "Set it to the id of one of the classes.",
			});
		}
		return node;
	});
	const [from, to] = ends;
	if (from && to && isClassGeneralization(relationship.kind))
		generalizationIssues(sheet, relationship.kind, from, to, path);
	endLabelIssues(sheet, relationship, path);
	if (relationship.label !== undefined && relationship.label.length > CLASS_MAX_NAME_LENGTH) {
		issues.push({
			code: "class_text_too_long",
			path: `${path}.label`,
			message: `The label of "${relationship.id}" is longer than ${CLASS_MAX_NAME_LENGTH} characters.`,
			hint: "Shorten the label.",
		});
	}
}

function generalizationIssues(
	{ issues, pairs, generalizations }: ValidationSheet,
	kind: ClassRelationship["kind"],
	from: ClassNode,
	to: ClassNode,
	path: string,
): void {
	const pair = `${kind}\u0000${from.id}\u0000${to.id}`;
	const [fromKind, toKind] = [classNodeKind(from), classNodeKind(to)];
	if (pairs.has(pair)) {
		issues.push({
			code: kind === "inheritance" ? "invalid_inheritance" : "invalid_realization",
			path,
			message: `"${from.id}" ${kind === "inheritance" ? "extends" : "implements"} "${to.id}" more than once.`,
			hint: "Draw each generalization once.",
		});
	} else if (from.id === to.id) {
		issues.push({
			code: "inheritance_cycle",
			path,
			message: `"${from.id}" ${kind === "inheritance" ? "extends" : "implements"} itself.`,
			hint: "A class extends or implements another class, never itself.",
		});
	} else if (kind === "inheritance" && (fromKind === "interface") !== (toKind === "interface")) {
		issues.push({
			code: "invalid_inheritance",
			path,
			message:
				fromKind === "interface"
					? `Interface "${from.id}" extends "${to.id}", which is not an interface.`
					: `"${from.id}" extends interface "${to.id}".`,
			hint:
				fromKind === "interface"
					? "An interface extends only interfaces; make the class implement the interface instead (a realization from the class to the interface)."
					: 'A class implements an interface: use kind "realization" from the class to the interface.',
		});
	} else if (kind === "realization" && (fromKind === "interface" || toKind !== "interface")) {
		issues.push({
			code: "invalid_realization",
			path,
			message:
				fromKind === "interface"
					? `Interface "${from.id}" implements "${to.id}".`
					: `"${from.id}" implements "${to.id}", which is not an interface.`,
			hint:
				fromKind === "interface"
					? 'An interface extends another interface: use kind "inheritance".'
					: 'Mark "to" as kind "interface", or use kind "inheritance" to extend a class.',
		});
	}
	pairs.add(pair);
	if (from.id !== to.id)
		generalizations.set(from.id, [...(generalizations.get(from.id) ?? []), to.id]);
}

function endLabelIssues(
	{ issues }: ValidationSheet,
	relationship: ClassRelationship,
	path: string,
): void {
	const { kind } = relationship;
	const ended = hasClassEnds(kind);
	for (const end of ["from", "to"] as const) {
		for (const key of [`${end}Multiplicity`, `${end}Role`] as const) {
			const value = relationship[key];
			if (value === undefined) continue;
			if (!ended) {
				issues.push({
					code: "misplaced_end_label",
					path: `${path}.${key}`,
					message: `${kind === "dependency" ? "A dependency" : `An ${kind}`} "${relationship.id}" has a ${key.endsWith("Role") ? "role" : "multiplicity"}.`,
					hint: "Only associations, compositions and aggregations carry multiplicities and roles; drop it.",
				});
			} else if (value.length > CLASS_MAX_NAME_LENGTH || /\n/u.test(value)) {
				issues.push({
					code: "class_text_too_long",
					path: `${path}.${key}`,
					message: `"${value}" at an end of "${relationship.id}" is longer than ${CLASS_MAX_NAME_LENGTH} characters or spans lines.`,
					hint: "Write it on one short line.",
				});
			} else if (key.endsWith("Multiplicity") && !isClassMultiplicity(value)) {
				issues.push({
					code: "invalid_multiplicity",
					path: `${path}.${key}`,
					message: `Multiplicity "${value}" of "${relationship.id}" is not a UML multiplicity.`,
					hint: 'Write a bound or a range: "1", "0..1", "*", "1..*", "0..*" or "2..4".',
				});
			} else if (
				key === "fromMultiplicity" &&
				kind === "composition" &&
				!["1", "0..1", "1..1"].includes(value.trim())
			) {
				issues.push({
					code: "invalid_multiplicity",
					path: `${path}.${key}`,
					message: `Composition "${relationship.id}" gives its whole "${relationship.from}" multiplicity "${value}".`,
					hint: 'A part belongs to one whole at a time: write "1" or "0..1", or use an aggregation for a shared part.',
				});
			}
		}
	}
	if (relationship.navigable !== undefined && !ended) {
		issues.push({
			code: "misplaced_end_label",
			path: `${path}.navigable`,
			message: `${kind === "dependency" ? "A dependency" : `An ${kind}`} "${relationship.id}" is marked navigable.`,
			hint:
				kind === "dependency"
					? "A dependency always draws its arrow; drop navigable."
					: "Only associations, compositions and aggregations take navigable; drop it.",
		});
	}
}

function inheritanceCycleIssues({ issues, generalizations }: ValidationSheet): void {
	const state = new Map<string, 1 | 2>();
	const cycle = (id: string, trail: readonly string[]): readonly string[] | undefined => {
		state.set(id, 1);
		for (const parent of generalizations.get(id) ?? []) {
			if (state.get(parent) === 1) return [...trail.slice(trail.indexOf(parent)), parent];
			if (state.get(parent) === undefined) {
				const found = cycle(parent, [...trail, parent]);
				if (found) return found;
			}
		}
		state.set(id, 2);
		return undefined;
	};
	for (const id of generalizations.keys()) {
		if (state.has(id)) continue;
		const found = cycle(id, [id]);
		if (found) {
			issues.push({
				code: "inheritance_cycle",
				path: "relationships",
				message: `Inheritance runs in a cycle: ${found.join(" → ")}.`,
				hint: "A class never extends one of its own subclasses; drop or reverse one generalization.",
			});
			break;
		}
	}
}

export class ClassValidationError extends Schema.TaggedError<
	ClassValidationError,
	{ readonly brand: unique symbol }
>()("ClassValidationError", {
	message: Schema.String,
	issues: Schema.Array(ClassValidationIssue),
}) {
	static fromIssues(issues: readonly ClassValidationIssue[]): ClassValidationError {
		return ClassValidationError.make({
			issues,
			message: Option.match(Arr.head(issues), {
				onNone: () => "Class diagram failed semantic validation.",
				onSome: (issue) => issue.message,
			}),
		});
	}
}

export function validateClassDiagram(
	diagram: ClassDiagram,
): Result.Result<ClassDiagram, ClassValidationError> {
	const issues = getClassValidationIssues(diagram);
	return issues.length > 0
		? Result.fail(ClassValidationError.fromIssues(issues))
		: Result.succeed(diagram);
}

export function parseClassDiagram(
	input: unknown,
): Result.Result<ClassDiagram, Schema.SchemaError | ClassValidationError> {
	return Result.flatMap(
		Schema.decodeUnknownResult(ClassDiagram, { errors: "all" })(input),
		validateClassDiagram,
	);
}
