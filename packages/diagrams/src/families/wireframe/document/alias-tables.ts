import { String as Str, Record as Rec, Predicate } from "effect";
import { WIREFRAME_CHART_KINDS } from "./wireframe-schemas";

/**
 * The first of `keys` a record sets, removed from `rest`. An empty string or
 * null reads as unset, except where a list belongs (`list`): a null there is
 * kept for the schema to reject with its repair hint, never dropped.
 */
export function take(
	rest: Record<string, unknown>,
	keys: readonly string[],
	list = false,
): unknown {
	let found: unknown;
	for (const key of keys) {
		const value = rest[key];
		if (found === undefined && value !== undefined && value !== "" && (list || value !== null))
			found = value;
		delete rest[key];
	}
	return found;
}

/** A number written where words belong is those words: a KPI of 0 reads "0". */
export const words = (value: unknown) =>
	typeof value === "number" && Number.isFinite(value) ? String(value) : value;

/** An alias table's own entry for `name`; inherited names such as `constructor` are no alias. */
export const alias = (table: Readonly<Record<string, string>>, name: string) =>
	Rec.has(table, name) ? table[name] : undefined;

export const squash = (value: string) => Str.replace(/[\s_-]+/gu, "")(Str.toLowerCase(value));

/** Component type names models write, squashed, and the type each means. */
export const TYPE_ALIASES: Readonly<Record<string, string>> = {
	h1: "heading",
	h2: "heading",
	h3: "heading",
	h4: "heading",
	title: "heading",
	headline: "heading",
	paragraph: "text",
	p: "text",
	body: "text",
	copy: "text",
	label: "text",
	caption: "text",
	description: "text",
	placeholdertext: "text",
	anchor: "link",
	hyperlink: "link",
	textlink: "link",
	tag: "badge",
	chip: "badge",
	pill: "badge",
	status: "badge",
	cta: "button",
	btn: "button",
	textinput: "input",
	textfield: "input",
	field: "input",
	inputfield: "input",
	formfield: "input",
	email: "input",
	password: "input",
	textbox: "input",
	multiline: "textarea",
	dropdown: "select",
	picker: "select",
	combobox: "select",
	check: "checkbox",
	radiobutton: "radio",
	switch: "toggle",
	searchbar: "search",
	searchbox: "search",
	searchinput: "search",
	searchfield: "search",
	tab: "tabs",
	tabbar: "tabs",
	segmented: "tabs",
	menu: "nav",
	navbar: "nav",
	navigation: "nav",
	navlinks: "nav",
	menubar: "nav",
	links: "nav",
	breadcrumb: "breadcrumbs",
	crumbs: "breadcrumbs",
	profile: "avatar",
	userpic: "avatar",
	img: "image",
	photo: "image",
	picture: "image",
	thumbnail: "image",
	media: "image",
	logo: "image",
	graph: "chart",
	barchart: "chart",
	linechart: "chart",
	piechart: "chart",
	sparkline: "chart",
	datatable: "table",
	datagrid: "table",
	ul: "list",
	ol: "list",
	bullets: "list",
	bulletlist: "list",
	hr: "divider",
	separator: "divider",
	rule: "divider",
	topbar: "header",
	appbar: "header",
	toolbar: "header",
	bottombar: "footer",
	actionbar: "footer",
	savebar: "footer",
	aside: "sidebar",
	sidenav: "sidebar",
	drawer: "sidebar",
	container: "main",
	content: "main",
	page: "main",
	dialog: "modal",
	popup: "modal",
	popover: "modal",
	panel: "card",
	tile: "card",
	box: "card",
	kpi: "card",
	stat: "card",
	metric: "card",
	stack: "column",
	vstack: "column",
	vertical: "column",
	col: "column",
	form: "column",
	fieldset: "column",
	group: "column",
	hstack: "row",
	horizontal: "row",
	buttongroup: "row",
	actions: "row",
};

export const TEXT_KEYS = ["text", "label", "title", "value", "content", "name", "caption"];

export const LABEL_KEYS = ["label", "text", "title", "name", "alt", "caption", "initials"];

export const TITLE_KEYS = ["title", "label", "text", "heading", "name"];

export const CHILDREN_KEYS = ["children", "components", "elements", "content", "body", "fields"];

export const ITEM_KEYS = ["items", "options", "links", "tabs", "entries", "crumbs", "values"];

/** An item written as an object reads as its text; `active: true` marks it the active one. */
export function itemText(item: unknown): unknown {
	if (!Predicate.isObject(item)) return words(item);
	// An object naming none of these stays as written, for the schema to reject.
	return words(
		item["text"] ?? item["label"] ?? item["title"] ?? item["name"] ?? item["value"] ?? item,
	);
}

/** The chart a kind's common names draw: columns and histograms are bars, a donut is a pie. */
const CHART_KIND_ALIASES: Readonly<Record<string, (typeof WIREFRAME_CHART_KINDS)[number]>> = {
	column: "bar",
	columns: "bar",
	histogram: "bar",
	stackedbar: "bar",
	horizontalbar: "bar",
	donut: "pie",
	doughnut: "pie",
	ring: "pie",
	area: "line",
	trend: "line",
	timeseries: "line",
	sparkline: "line",
	spline: "line",
};

export function chartKind(value: string): (typeof WIREFRAME_CHART_KINDS)[number] | undefined {
	return (WIREFRAME_CHART_KINDS as readonly string[]).includes(value)
		? (value as (typeof WIREFRAME_CHART_KINDS)[number])
		: CHART_KIND_ALIASES[value];
}

export const DEVICE_ALIASES: Readonly<Record<string, string>> = {
	phone: "mobile",
	mobile: "mobile",
	iphone: "mobile",
	android: "mobile",
	ios: "mobile",
	smartphone: "mobile",
	tablet: "tablet",
	ipad: "tablet",
	desktop: "desktop",
	web: "desktop",
	browser: "desktop",
	laptop: "desktop",
	webapp: "desktop",
};
