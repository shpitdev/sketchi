import { Effect, Schema, Array as Arr } from "effect";
import { DiagramStyle, SKETCHI_DIAGRAM_STYLE } from "@sketchi/drawing";

export const wireframeDiagramType = "wireframe" as const;

export const WIREFRAME_DEVICES = ["desktop", "tablet", "mobile"] as const;

export type WireframeDevice = (typeof WIREFRAME_DEVICES)[number];

const WIREFRAME_CONTAINER_TYPES = [
	"header",
	"footer",
	"sidebar",
	"main",
	"section",
	"card",
	"modal",
	"row",
	"column",
	"grid",
] as const;

const WIREFRAME_WIDGET_TYPES = [
	"heading",
	"text",
	"link",
	"badge",
	"button",
	"input",
	"textarea",
	"select",
	"checkbox",
	"radio",
	"toggle",
	"search",
	"tabs",
	"nav",
	"breadcrumbs",
	"avatar",
	"icon",
	"image",
	"chart",
	"table",
	"list",
	"divider",
] as const;

export const WIREFRAME_COMPONENT_TYPES = [
	...WIREFRAME_CONTAINER_TYPES,
	...WIREFRAME_WIDGET_TYPES,
] as const;

export type WireframeComponentType = (typeof WIREFRAME_COMPONENT_TYPES)[number];

const WIREFRAME_ALIGNMENTS = ["start", "center", "end", "between"] as const;

export type WireframeAlignment = (typeof WIREFRAME_ALIGNMENTS)[number];

export const WIREFRAME_CHART_KINDS = ["bar", "line", "pie"] as const;

const WIREFRAME_IMAGE_ASPECTS = ["wide", "square", "tall"] as const;

export const WIREFRAME_MAX_SCREENS = 6;

export const WIREFRAME_MAX_COMPONENTS = 160;

export const WIREFRAME_MAX_DEPTH = 8;

export const WIREFRAME_MAX_ITEMS = 12;

export const WIREFRAME_MAX_TABLE_COLUMNS = 8;

export const WIREFRAME_MAX_ROWS = 8;

export const WIREFRAME_MAX_GRID_COLUMNS = 6;

export const WIREFRAME_MAX_LABEL_LENGTH = 60;

export const WIREFRAME_MAX_HEADING_LENGTH = 80;

export const WIREFRAME_MAX_TEXT_LENGTH = 280;

/** Each component's share is bounded by wireframeElementEstimate. */
export const WIREFRAME_MAX_ELEMENTS = 560;

export const WIREFRAME_MAX_ISSUES = 20;

export interface WireframeComponent {
	readonly type: WireframeComponentType;
	readonly text?: string;
	readonly label?: string;
	readonly title?: string;
	readonly placeholder?: string;
	readonly value?: string;
	readonly level?: number;
	readonly lines?: number;
	readonly variant?: "primary" | "secondary";
	readonly checked?: boolean;
	readonly disabled?: boolean;
	readonly items?: readonly string[];
	readonly active?: string;
	readonly columns?: number | readonly string[];
	readonly rows?: number;
	readonly kind?: (typeof WIREFRAME_CHART_KINDS)[number];
	readonly aspect?: (typeof WIREFRAME_IMAGE_ASPECTS)[number];
	readonly side?: "left" | "right";
	readonly align?: WireframeAlignment;
	readonly target?: string;
	readonly children?: readonly WireframeComponent[];
}

const WireframeComponentReference: Schema.Codec<WireframeComponent> = Schema.suspend(
	(): Schema.Codec<WireframeComponent> => WireframeComponentSchema,
);

const WireframeComponentSchema: Schema.Codec<WireframeComponent> = Schema.Struct({
	type: Schema.Literals(WIREFRAME_COMPONENT_TYPES),
	text: Schema.optionalKey(Schema.NonEmptyString),
	label: Schema.optionalKey(Schema.NonEmptyString),
	title: Schema.optionalKey(Schema.NonEmptyString),
	placeholder: Schema.optionalKey(Schema.NonEmptyString),
	value: Schema.optionalKey(Schema.NonEmptyString),
	level: Schema.optionalKey(Schema.Int),
	lines: Schema.optionalKey(Schema.Int),
	variant: Schema.optionalKey(Schema.Literals(["primary", "secondary"])),
	checked: Schema.optionalKey(Schema.Boolean),
	disabled: Schema.optionalKey(Schema.Boolean),
	items: Schema.optionalKey(Schema.Array(Schema.NonEmptyString)),
	active: Schema.optionalKey(Schema.NonEmptyString),
	columns: Schema.optionalKey(Schema.Union([Schema.Int, Schema.Array(Schema.NonEmptyString)])),
	rows: Schema.optionalKey(Schema.Int),
	kind: Schema.optionalKey(Schema.Literals(WIREFRAME_CHART_KINDS)),
	aspect: Schema.optionalKey(Schema.Literals(WIREFRAME_IMAGE_ASPECTS)),
	side: Schema.optionalKey(Schema.Literals(["left", "right"])),
	align: Schema.optionalKey(Schema.Literals(WIREFRAME_ALIGNMENTS)),
	target: Schema.optionalKey(Schema.NonEmptyString),
	children: Schema.optionalKey(Schema.Array(WireframeComponentReference)),
});

const ScreenDocument = Schema.Struct({
	id: Schema.optionalKey(Schema.NonEmptyString),
	name: Schema.NonEmptyString,
	device: Schema.Literals(WIREFRAME_DEVICES).pipe(
		Schema.withDecodingDefault(Effect.succeed("desktop" as const)),
	),
	align: Schema.optionalKey(Schema.Literals(WIREFRAME_ALIGNMENTS)),
	children: Schema.Array(WireframeComponentReference).pipe(Schema.mutable),
});

export const WireframeScreen = ScreenDocument.mapFields((fields) => ({
	...fields,
	id: Schema.NonEmptyString,
})).annotate({ identifier: "WireframeScreen" });

export interface WireframeScreen extends Schema.Schema.Type<typeof WireframeScreen> {}

export const WireframeDocument = Schema.Struct({
	id: Schema.optionalKey(Schema.NonEmptyString),
	title: Schema.NonEmptyString,
	screens: Schema.Array(ScreenDocument).pipe(Schema.mutable, Schema.check(Schema.isMinLength(1))),
	style: DiagramStyle.pipe(
		Schema.withDecodingDefault(Effect.succeed({ ...SKETCHI_DIAGRAM_STYLE })),
	),
});

export interface WireframeDocument extends Schema.Schema.Type<typeof WireframeDocument> {}

export const WireframeDiagram = WireframeDocument.mapFields((fields) => ({
	...fields,
	id: Schema.NonEmptyString,
	type: Schema.Literal(wireframeDiagramType),
	screens: Schema.Array(WireframeScreen).pipe(Schema.mutable, Schema.check(Schema.isMinLength(1))),
})).annotate({ identifier: "WireframeDiagram" });

export interface WireframeDiagram extends Schema.Schema.Type<typeof WireframeDiagram> {}

export const WireframeValidationIssueCodeSchema = Schema.Literals([
	"wireframe_too_large",
	"invalid_screen_id",
	"duplicate_screen_id",
	"empty_wireframe_screen",
	"unknown_wireframe_target",
	"empty_wireframe_container",
	"missing_wireframe_text",
	"wireframe_text_too_long",
	"invalid_wireframe_option",
]);

export type WireframeValidationIssueCode = typeof WireframeValidationIssueCodeSchema.Type;

export const WireframeValidationIssue = Schema.Struct({
	code: WireframeValidationIssueCodeSchema,
	path: Schema.NonEmptyString,
	message: Schema.NonEmptyString,
	hint: Schema.NonEmptyString,
}).annotate({ identifier: "WireframeValidationIssue" });

export interface WireframeValidationIssue extends Schema.Schema.Type<
	typeof WireframeValidationIssue
> {}

export const CONTAINERS: ReadonlySet<string> = new Set(WIREFRAME_CONTAINER_TYPES);

export function isWireframeContainer(component: Pick<WireframeComponent, "type">): boolean {
	return CONTAINERS.has(component.type);
}

export const TEXT_TYPES: ReadonlySet<string> = new Set([
	"heading",
	"text",
	"link",
	"badge",
	"button",
]);

export const LABEL_TYPES: ReadonlySet<string> = new Set([
	"input",
	"textarea",
	"select",
	"checkbox",
	"radio",
	"toggle",
	"avatar",
	"icon",
	"image",
	"chart",
]);

export const ITEM_TYPES: ReadonlySet<string> = new Set(["tabs", "nav", "breadcrumbs", "list"]);

export const PLACEHOLDER_TYPES: ReadonlySet<string> = new Set([
	"input",
	"textarea",
	"select",
	"search",
]);

export const CHECKED_TYPES: ReadonlySet<string> = new Set(["checkbox", "radio", "toggle"]);

const DISABLED_TYPES: ReadonlySet<string> = new Set([
	"button",
	"input",
	"textarea",
	"select",
	"checkbox",
	"radio",
	"toggle",
	"search",
	"link",
]);

export const OPTION_TYPES: Readonly<Record<string, ReadonlySet<string>>> = {
	text: TEXT_TYPES,
	label: LABEL_TYPES,
	title: CONTAINERS,
	placeholder: PLACEHOLDER_TYPES,
	value: PLACEHOLDER_TYPES,
	level: new Set(["heading"]),
	lines: new Set(["text"]),
	variant: new Set(["button"]),
	checked: CHECKED_TYPES,
	disabled: DISABLED_TYPES,
	items: ITEM_TYPES,
	active: new Set(["tabs", "nav"]),
	columns: new Set(["grid", "table"]),
	rows: new Set(["table", "textarea"]),
	kind: new Set(["chart"]),
	aspect: new Set(["image"]),
	side: new Set(["sidebar"]),
	align: CONTAINERS,
	target: new Set(["button", "link"]),
	children: CONTAINERS,
};

export function wireframeComponentWords(component: WireframeComponent): string[] {
	return Arr.filter(
		[
			component.text,
			component.label,
			component.title,
			component.placeholder,
			component.value,
			...(component.items ?? []),
			...(Arr.isArray(component.columns) ? component.columns : []),
		],
		(value): value is string => value !== undefined,
	);
}

export const WIREFRAME_DEFAULT_TABLE_ROWS = 4;

export const WIREFRAME_DEFAULT_TEXT_LINES = 3;
