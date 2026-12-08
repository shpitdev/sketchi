import { Effect, Schema, Array as Arr } from "effect";
import { DiagramStyle, SKETCHI_DIAGRAM_STYLE } from "@sketchi/drawing";

export const wireframeDiagramType = "wireframe" as const;

/** Each device sets its screen's width and least height. */
export const WIREFRAME_DEVICES = ["desktop", "tablet", "mobile"] as const;

export type WireframeDevice = (typeof WIREFRAME_DEVICES)[number];

/** Components that hold other components. */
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

/** Components drawn from their own fields; none holds children. */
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

/** More screens stop reading as one sheet; draw each flow on its own. */
export const WIREFRAME_MAX_SCREENS = 6;

export const WIREFRAME_MAX_COMPONENTS = 160;

/** Containers nested deeper than this leave no room for their content. */
export const WIREFRAME_MAX_DEPTH = 8;

/** Items of one list, tab bar, menu or trail. */
export const WIREFRAME_MAX_ITEMS = 12;

export const WIREFRAME_MAX_TABLE_COLUMNS = 8;

/** Placeholder rows of a table and lines of a paragraph or text area. */
export const WIREFRAME_MAX_ROWS = 8;

export const WIREFRAME_MAX_GRID_COLUMNS = 6;

export const WIREFRAME_MAX_LABEL_LENGTH = 60;

export const WIREFRAME_MAX_HEADING_LENGTH = 80;

export const WIREFRAME_MAX_TEXT_LENGTH = 280;

/** What one scene may draw; each component's share is bounded by wireframeElementEstimate. */
export const WIREFRAME_MAX_ELEMENTS = 560;

export const WIREFRAME_MAX_ISSUES = 20;

/**
 * One component of a screen. A container (header, footer, sidebar, main,
 * section, card, modal, row, column, grid) holds `children`; a widget draws
 * from its own fields. `text` is what a heading, paragraph, link, badge or
 * button says; `label` names a form control or the placeholder (avatar, icon,
 * image, chart) it depicts; `title` heads a container. No field takes a
 * coordinate or a size: the renderer places everything.
 */
export interface WireframeComponent {
	readonly type: WireframeComponentType;
	readonly text?: string;
	readonly label?: string;
	readonly title?: string;
	/** Hint text inside an empty input, text area, select or search bar. */
	readonly placeholder?: string;
	/** What an input, text area, select or search bar shows filled in. */
	readonly value?: string;
	/** Heading level: 1 is the page title. */
	readonly level?: number;
	/** Placeholder lines of a paragraph drawn without text. */
	readonly lines?: number;
	/** A primary button carries the screen's main action in the accent color. */
	readonly variant?: "primary" | "secondary";
	/** A checkbox, radio or toggle that is on. */
	readonly checked?: boolean;
	readonly disabled?: boolean;
	/** Tabs, nav items, breadcrumbs or list items, in order. */
	readonly items?: readonly string[];
	/** The selected tab or nav item: one of `items`. */
	readonly active?: string;
	/** A grid's column count, or a table's column headers. */
	readonly columns?: number | readonly string[];
	/** Placeholder rows of a table, or lines of a text area. */
	readonly rows?: number;
	/** What a chart placeholder sketches. */
	readonly kind?: (typeof WIREFRAME_CHART_KINDS)[number];
	/** An image placeholder's shape: wide (16:9, the default), square or tall (3:4). */
	readonly aspect?: (typeof WIREFRAME_IMAGE_ASPECTS)[number];
	/** The side of the screen a sidebar sits on. */
	readonly side?: "left" | "right";
	/**
	 * Where a container's children sit: across a row (start, center, end, or
	 * between, which spreads them to both ends) or within a column (start
	 * stretches fields to the full width; center and end keep them at their own).
	 */
	readonly align?: WireframeAlignment;
	/** The screen a button or link opens, by id, drawn as an arrow to that screen. */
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

/**
 * One screen, drawn as a frame the size of its device. Its header spans the
 * top, its footer the bottom, a sidebar one side between them, a modal floats
 * over the rest, and every other component stacks down the content area.
 */
const ScreenDocument = Schema.Struct({
	id: Schema.optionalKey(Schema.NonEmptyString),
	name: Schema.NonEmptyString,
	device: Schema.Literals(WIREFRAME_DEVICES).pipe(
		Schema.withDecodingDefault(Effect.succeed("desktop" as const)),
	),
	/** Where the content area's children sit, as a column's align does. */
	align: Schema.optionalKey(Schema.Literals(WIREFRAME_ALIGNMENTS)),
	children: Schema.Array(WireframeComponentReference).pipe(Schema.mutable),
});

export const WireframeScreen = ScreenDocument.mapFields((fields) => ({
	...fields,
	id: Schema.NonEmptyString,
})).annotate({ identifier: "WireframeScreen" });

export interface WireframeScreen extends Schema.Schema.Type<typeof WireframeScreen> {}

/**
 * The canonical wireframe: low-fidelity screens, each a tree of components.
 * The renderer owns every coordinate. Every surface that accepts, generates,
 * renders or evaluates a wireframe uses this shape.
 */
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
	/** Dotted path into the diagram, for example `screens.[0].children.[2].text`. */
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

/** Widgets whose words are `text`. */
export const TEXT_TYPES: ReadonlySet<string> = new Set([
	"heading",
	"text",
	"link",
	"badge",
	"button",
]);

/** Widgets named by `label`. */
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

/** Which components each optional field applies to. */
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

/** The words a component shows, for checks that read a wireframe back. */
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

/** Placeholder rows a table draws when it states none. */
export const WIREFRAME_DEFAULT_TABLE_ROWS = 4;

/** Placeholder lines a paragraph without text draws when it states none. */
export const WIREFRAME_DEFAULT_TEXT_LINES = 3;
