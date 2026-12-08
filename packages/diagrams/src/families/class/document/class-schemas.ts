import { Effect, Schema } from "effect";

import { DiagramStyle, SKETCHI_DIAGRAM_STYLE } from "@sketchi/drawing";

export const classDiagramType = "class" as const;

/**
 * Abstract classes, interfaces and enums show a keyword over the name, since a drawn name
 * cannot be italic.
 */
const CLASS_KINDS = ["class", "abstract", "interface", "enum"] as const;
const ClassKindSchema = Schema.Literals(CLASS_KINDS);
export type ClassKind = (typeof CLASS_KINDS)[number];

const CLASS_VISIBILITIES = ["public", "private", "protected", "package"] as const;
const ClassVisibilitySchema = Schema.Literals(CLASS_VISIBILITIES);
export type ClassVisibility = (typeof CLASS_VISIBILITIES)[number];

/**
 * `from` and `to` differ by kind: inheritance and realization point from the subclass to its
 * parent; composition and aggregation make `from` the whole and `to` the part; dependency means
 * `from` uses `to`.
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

export function isClassGeneralization(kind: ClassRelationshipKind): boolean {
	return kind === "inheritance" || kind === "realization";
}

export function hasClassEnds(kind: ClassRelationshipKind): boolean {
	return kind === "association" || kind === "composition" || kind === "aggregation";
}

export const ClassAttribute = Schema.Struct({
	name: Schema.NonEmptyString,
	type: Schema.optionalKey(Schema.NonEmptyString),
	visibility: Schema.optionalKey(ClassVisibilitySchema),
	static: Schema.optionalKey(Schema.Boolean),
}).annotate({ identifier: "ClassAttribute" });

export interface ClassAttribute extends Schema.Schema.Type<typeof ClassAttribute> {}

const ClassParameter = Schema.Struct({
	name: Schema.NonEmptyString,
	type: Schema.optionalKey(Schema.NonEmptyString),
}).annotate({ identifier: "ClassParameter" });

interface ClassParameter extends Schema.Schema.Type<typeof ClassParameter> {}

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

export const ClassNode = Schema.Struct({
	id: Schema.NonEmptyString,
	name: Schema.optionalKey(Schema.NonEmptyString),
	kind: Schema.optionalKey(ClassKindSchema),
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

export const ClassRelationship = Schema.Struct({
	id: Schema.NonEmptyString,
	kind: ClassRelationshipKindSchema,
	from: Schema.NonEmptyString,
	to: Schema.NonEmptyString,
	fromMultiplicity: Schema.optionalKey(Schema.NonEmptyString),
	toMultiplicity: Schema.optionalKey(Schema.NonEmptyString),
	fromRole: Schema.optionalKey(Schema.NonEmptyString),
	toRole: Schema.optionalKey(Schema.NonEmptyString),
	navigable: Schema.optionalKey(Schema.Boolean),
	label: Schema.optionalKey(Schema.NonEmptyString),
}).annotate({ identifier: "ClassRelationship" });

export interface ClassRelationship extends Schema.Schema.Type<typeof ClassRelationship> {}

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
	path: Schema.NonEmptyString,
	message: Schema.NonEmptyString,
	hint: Schema.NonEmptyString,
}).annotate({ identifier: "ClassValidationIssue" });

export interface ClassValidationIssue extends Schema.Schema.Type<typeof ClassValidationIssue> {}

export function classNodeName(node: Pick<ClassNode, "id" | "name">): string {
	return node.name ?? node.id;
}

export function classNodeKind(node: Pick<ClassNode, "kind">): ClassKind {
	return node.kind ?? "class";
}
