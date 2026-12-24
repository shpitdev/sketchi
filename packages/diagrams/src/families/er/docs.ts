import { ER_RULES } from "./rules";
const PROMPT = "the prompt";
const DELIVERY_OPTIONS = `{ artifactFormats: ["scene", "excalidraw", "png"], inlineArtifacts: [] }`;

const SPEC =
	"spec: { id?, title, entities: [{ id, name?, fields }], relationships: [{ id?, from, to, fromCardinality, toCardinality, label? }] }";
const LAYOUT =
	"The renderer draws each entity as a table and each relationship as a crow's-foot line between the rows it joins.";
const DOCUMENT_RULES = [
	`${ER_RULES.fields} ${ER_RULES.ids}`,
	[
		ER_RULES.direction(PROMPT),
		ER_RULES.cardinalities,
		ER_RULES.cardinalityFromKeys(PROMPT),
		ER_RULES.example,
	].join(" "),
	ER_RULES.copy(PROMPT),
];

export const docs = {
	choice: { label: "ER diagram", hint: "best for database tables, keys and relationships" },
	summary: "database schemas: tables, fields, keys and relationships",
	fastPath: `spec: { title, entities: [{ id, fields: ["id uuid PK", "customer_id uuid FK", "email text UK", "note text?"] }], relationships: [{ from: "orders.customer_id", to: "customers.id", fromCardinality: "zero-or-many", toCardinality: "one", label? }] }. ${ER_RULES.cardinalities}`,
	codeHint: "database schemas",
	catalogOrder: 9,
	fastPathOrder: 6,
	studioOrder: 6,
	chatNames: ["ER diagram", "ERD", "entity-relationship diagram", "database schema"],
	chatUse: `with { spec: ErSpec } for database schemas and entity relationships: entities (tables) with fields and keys, and the relationships between them. ${[ER_RULES.fields, ER_RULES.ids, ER_RULES.direction("the user"), ER_RULES.cardinalities, ER_RULES.cardinalityFromKeys("the user"), ER_RULES.example, ER_RULES.copy("the user")].join(" ")} The marker at an end counts its rows per one row of the opposite end: "Each A has zero or one B" puts zero-or-one, a circle and bar, at B, not at A. If the user's sentences and explicit markers disagree, draw the markers and say what conflicts; never claim both match. Change no field or end the user did not ask to change. The host lays out tables and crow's-foot lines.`,
	noun: "ER diagram",
	toolName: "build_er_diagram" as const,
	toolDescription:
		'Build and persist a native ER diagram: entities drawn as tables of fields with PK, FK and UK markers, and relationships with a cardinality at each end ("one", "zero-or-one", "many", "one-or-many" or "zero-or-many") drawn as crow\'s-foot lines between the rows they join. Fields may be strings "name type markers"; relationship ends are "entity.field" or an entity id. The host lays out the tables. Repair structured issues, up to three total attempts.',
	fieldsAndRules: [SPEC, LAYOUT, ...DOCUMENT_RULES],

	entry: (requestType: string) => ({
		id: "buildErDiagram",
		kind: "operation" as const,
		title: "buildErDiagram",
		topic: "buildErDiagram" as const,
		keywords: [
			"er diagram",
			"erd",
			"entity relationship",
			"database schema",
			"tables",
			"foreign key",
			"crow's foot",
			"data model",
		],
		snippet: "Create a native ER diagram from entities, their fields and keys, and relationships.",
		content: [
			`buildErDiagram accepts { ${SPEC}, options? }. ${LAYOUT}`,
			...DOCUMENT_RULES,
			requestType,
		].join("\n\n"),
		examples: [
			{
				title: "Customers and orders",
				language: "js" as const,
				code: `async () => sketchi.buildErDiagram({ spec: { title: "Shop", entities: [{ id: "customers", fields: ["id uuid PK", "email text UK"] }, { id: "orders", fields: ["id uuid PK", "customer_id uuid FK", "shipped_at date?"] }], relationships: [{ from: "orders.customer_id", to: "customers.id", fromCardinality: "zero-or-many", toCardinality: "one", label: "places" }] }, options: ${DELIVERY_OPTIONS} })`,
			},
		],
	}),
};
