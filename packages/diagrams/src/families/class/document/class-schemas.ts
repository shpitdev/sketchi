import { Effect, Schema } from "effect";

import { DiagramStyle, SKETCHI_DIAGRAM_STYLE } from "@sketchi/drawing";

export const classDiagramType = "class" as const;

/**
 * What a class box stands for. An abstract class, an interface and an enum
 * show their keyword over the name, since a drawn name cannot be italic.
 */
const CLASS_KINDS = ["class", "abstract", "interface", "enum"] as const;
const ClassKindSchema = Schema.Literals(CLASS_KINDS);
export type ClassKind = (typeof CLASS_KINDS)[number];

/** Who may use a member, drawn `+`, `-`, `#` or `~` before its name. */
const CLASS_VISIBILITIES = ["public", "private", "protected", "package"] as const;
const ClassVisibilitySchema = Schema.Literals(CLASS_VISIBILITIES);
export type ClassVisibility = (typeof CLASS_VISIBILITIES)[number];

/**
 * How two classes relate, each drawn with its UML line and head:
 * - inheritance: `from` extends `to`; a solid line, a hollow triangle at `to`.
 * - realization: `from` implements the interface `to`; dashed, a hollow triangle at `to`.
 * - composition: `from` is the whole that owns the part `to`; a filled diamond at `from`.
 * - aggregation: `from` is the whole that holds the shared part `to`; a hollow diamond at `from`.
 * - association: `from` and `to` know each other.
 * - dependency: `from` uses `to`; dashed, an open arrow at `to`.
 *
 * An association, composition or aggregation marked navigable adds an open
 * arrow at `to`.
 */
export const CLASS_RELATIONSHIP_KINDS = [
	"inheritance",
	"realization",
	"composition",
	"aggregation",
	"association",
	"dependency",
] as const;
const ClassRelationshipKindSchema = Schema.Literals(CLASS_RELATIONSHIP_KINDS);
export type ClassRelationshipKind = (typeof CLASS_RELATIONSHIP_KINDS)[number];

/** Inheritance and realization: the kinds that build a hierarchy, drawn top-down. */
export function isClassGeneralization(kind: ClassRelationshipKind): boolean {
	return kind === "inheritance" || kind === "realization";
}

/** Kinds that carry multiplicities and role names at their ends. */
export function hasClassEnds(kind: ClassRelationshipKind): boolean {
	return kind === "association" || kind === "composition" || kind === "aggregation";
}

/** An attribute: `+ name: Type`, a class-wide one marked `{static}`. */
export const ClassAttribute = Schema.Struct({
	name: Schema.NonEmptyString,
	type: Schema.optionalKey(Schema.NonEmptyString),
	visibility: Schema.optionalKey(ClassVisibilitySchema),
	static: Schema.optionalKey(Schema.Boolean),
}).annotate({ identifier: "ClassAttribute" });

export interface ClassAttribute extends Schema.Schema.Type<typeof ClassAttribute> {}

/** One parameter of a method: `name: Type`. */
const ClassParameter = Schema.Struct({
	name: Schema.NonEmptyString,
	type: Schema.optionalKey(Schema.NonEmptyString),
}).annotate({ identifier: "ClassParameter" });

interface ClassParameter extends Schema.Schema.Type<typeof ClassParameter> {}

/** A method: `+ name(params): Return`, marked `{abstract}` or `{static}`. */
export const ClassMethod = Schema.Struct({
	name: Schema.NonEmptyString,
	params: Schema.Array(ClassParameter).pipe(
		Schema.mutable,
		Schema.withDecodingDefault(Effect.succeed([])),
	),
	returns: Schema.optionalKey(Schema.NonEmptyString),
	visibility: Schema.optionalKey(ClassVisibilitySchema),
	static: Schema.optionalKey(Schema.Boolean),
	abstract: Schema.optionalKey(Schema.Boolean),
}).annotate({ identifier: "ClassMethod" });

export interface ClassMethod extends Schema.Schema.Type<typeof ClassMethod> {}

/**
 * One class, interface or enum, drawn as a box of three compartments: its
 * name (under any keyword or stereotype), its attributes and its methods. An
 * enum lists its values as attributes.
 */
export const ClassNode = Schema.Struct({
	id: Schema.NonEmptyString,
	/** The name the box shows; the id when omitted. */
	name: Schema.optionalKey(Schema.NonEmptyString),
	kind: Schema.optionalKey(ClassKindSchema),
	/** A stereotype of your own, drawn `«stereotype»` over the name. */
	stereotype: Schema.optionalKey(Schema.NonEmptyString),
	attributes: Schema.Array(ClassAttribute).pipe(
		Schema.mutable,
		Schema.withDecodingDefault(Effect.succeed([])),
	),
	methods: Schema.Array(ClassMethod).pipe(
		Schema.mutable,
		Schema.withDecodingDefault(Effect.succeed([])),
	),
}).annotate({ identifier: "ClassNode" });

export interface ClassNode extends Schema.Schema.Type<typeof ClassNode> {}

/**
 * A relationship between two classes (see CLASS_RELATIONSHIP_KINDS for what
 * `from` and `to` mean in each kind). Associations, compositions and
 * aggregations carry a multiplicity and a role name at either end.
 */
export const ClassRelationship = Schema.Struct({
	id: Schema.NonEmptyString,
	kind: ClassRelationshipKindSchema,
	from: Schema.NonEmptyString,
	to: Schema.NonEmptyString,
	/** How many of `from` relate to one `to`: `1`, `0..1`, `*`, `1..*`, `2..4`. */
	fromMultiplicity: Schema.optionalKey(Schema.NonEmptyString),
	toMultiplicity: Schema.optionalKey(Schema.NonEmptyString),
	/** The name `from` plays for `to`, drawn at `from`'s end. */
	fromRole: Schema.optionalKey(Schema.NonEmptyString),
	toRole: Schema.optionalKey(Schema.NonEmptyString),
	/** `from` follows the line to `to`: an open arrow at `to` (associations, compositions, aggregations). */
	navigable: Schema.optionalKey(Schema.Boolean),
	label: Schema.optionalKey(Schema.NonEmptyString),
}).annotate({ identifier: "ClassRelationship" });

export interface ClassRelationship extends Schema.Schema.Type<typeof ClassRelationship> {}

/**
 * The canonical UML class diagram: classes with their members, and the
 * relationships between them. The renderer owns every coordinate. Every
 * surface that accepts, generates, renders or evaluates a class diagram uses
 * this shape.
 */
export const ClassDiagram = Schema.Struct({
	id: Schema.NonEmptyString,
	title: Schema.NonEmptyString,
	type: Schema.Literal(classDiagramType),
	classes: Schema.Array(ClassNode).pipe(Schema.mutable, Schema.check(Schema.isMinLength(1))),
	relationships: Schema.Array(ClassRelationship).pipe(
		Schema.mutable,
		Schema.withDecodingDefault(Effect.succeed([])),
	),
	style: DiagramStyle.pipe(
		Schema.withDecodingDefault(Effect.succeed({ ...SKETCHI_DIAGRAM_STYLE })),
	),
}).annotate({ identifier: "ClassDiagram" });

export interface ClassDiagram extends Schema.Schema.Type<typeof ClassDiagram> {}

/** Authored members share canonical fields, with shorthand and omitted relationship ids. */
const ClassAuthoredMethod = ClassMethod.mapFields((fields) => ({
	...fields,
	params: Schema.Array(Schema.Union([Schema.NonEmptyString, ClassParameter])).pipe(
		Schema.mutable,
		Schema.withDecodingDefaultKey(Effect.succeed([])),
	),
}));
export const ClassDocument = ClassDiagram.mapFields(({ type: _type, ...fields }) => ({
	...fields,
	id: Schema.optionalKey(ClassDiagram.fields.id),
	classes: Schema.Array(
		ClassNode.mapFields((node) => ({
			...node,
			attributes: Schema.Array(Schema.Union([Schema.NonEmptyString, ClassAttribute])).pipe(
				Schema.mutable,
				Schema.withDecodingDefaultKey(Effect.succeed([])),
			),
			methods: Schema.Array(Schema.Union([Schema.NonEmptyString, ClassAuthoredMethod])).pipe(
				Schema.mutable,
				Schema.withDecodingDefaultKey(Effect.succeed([])),
			),
		})),
	).pipe(Schema.mutable, Schema.check(Schema.isMinLength(1))),
	relationships: Schema.Array(
		ClassRelationship.mapFields((relationship) => ({
			...relationship,
			id: Schema.optionalKey(relationship.id),
		})),
	).pipe(Schema.mutable, Schema.withDecodingDefaultKey(Effect.succeed([]))),
})).annotate({ identifier: "ClassDocument" });
export interface ClassDocument extends Schema.Schema.Type<typeof ClassDocument> {}

export const ClassValidationIssueCodeSchema = Schema.Literals([
	"class_too_large",
	"invalid_class_id",
	"duplicate_class_id",
	"duplicate_class_name",
	"duplicate_member",
	"class_text_too_long",
	"duplicate_relationship_id",
	"missing_relationship_class",
	"inheritance_cycle",
	"invalid_inheritance",
	"invalid_realization",
	"invalid_multiplicity",
	"misplaced_end_label",
]);

export const ClassValidationIssue = Schema.Struct({
	code: ClassValidationIssueCodeSchema,
	/** Dotted path into the diagram, for example `relationships.[1].to`. */
	path: Schema.NonEmptyString,
	message: Schema.NonEmptyString,
	hint: Schema.NonEmptyString,
}).annotate({ identifier: "ClassValidationIssue" });

export interface ClassValidationIssue extends Schema.Schema.Type<typeof ClassValidationIssue> {}

/** The name a class box shows. */
export function classNodeName(node: Pick<ClassNode, "id" | "name">): string {
	return node.name ?? node.id;
}

/** The kind a class is drawn as: a plain class when omitted. */
export function classNodeKind(node: Pick<ClassNode, "kind">): ClassKind {
	return node.kind ?? "class";
}
