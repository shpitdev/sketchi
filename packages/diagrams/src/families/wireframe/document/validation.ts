import {
	Schema,
	Array as Arr,
	Option,
	Result,
	String as Str,
	Record as Rec,
	Predicate,
} from "effect";
import { alias, CHILDREN_KEYS, squash, take, TYPE_ALIASES } from "./alias-tables";
import {
	CHECKED_TYPES,
	CONTAINERS,
	OPTION_TYPES,
	WIREFRAME_DEFAULT_TABLE_ROWS,
	WIREFRAME_DEFAULT_TEXT_LINES,
	WIREFRAME_MAX_COMPONENTS,
	WIREFRAME_MAX_DEPTH,
	WIREFRAME_MAX_ELEMENTS,
	WIREFRAME_MAX_GRID_COLUMNS,
	WIREFRAME_MAX_HEADING_LENGTH,
	WIREFRAME_MAX_ISSUES,
	WIREFRAME_MAX_ITEMS,
	WIREFRAME_MAX_LABEL_LENGTH,
	WIREFRAME_MAX_ROWS,
	WIREFRAME_MAX_SCREENS,
	WIREFRAME_MAX_TABLE_COLUMNS,
	WIREFRAME_MAX_TEXT_LENGTH,
	type WireframeComponent,
	WireframeDiagram,
	WireframeValidationIssue,
	type WireframeValidationIssueCode,
} from "./wireframe-schemas";

/** Where a misplaced field belongs, for its repair hint. */
const OPTION_HINTS: Readonly<Record<string, string>> = {
	text: "Put a form control's or placeholder's name in label, and a container's in title.",
	label:
		"Put a heading's, paragraph's, link's, badge's or button's words in text, and a container's name in title.",
	title: "Only containers take a title; put a widget's words in text or label.",
	children:
		"Only containers (header, footer, sidebar, main, section, card, modal, row, column, grid) hold children.",
	columns: "columns is a grid's column count or a table's column headers.",
	rows: "rows is a table's placeholder row count or a text area's line count.",
	items:
		"items lists tabs, nav items, breadcrumbs or list items; a select shows its value, and each radio has its own label.",
	value: "value is what an input, text area, select or search bar shows filled in.",
	target: "Only a button or link opens another screen; set target on the control that does.",
};

/**
 * An upper bound on the scene elements one component draws by itself, not
 * counting its children. The renderer never draws more, so a wireframe within
 * WIREFRAME_MAX_ELEMENTS always fits a scene.
 */
function wireframeElementEstimate(component: WireframeComponent): number {
	// A control that opens a screen adds its arrow, and a link the box it binds to.
	return ownElementEstimate(component) + (component.target === undefined ? 0 : 2);
}

function ownElementEstimate(component: WireframeComponent): number {
	const items = component.items?.length ?? 0;
	switch (component.type) {
		case "table": {
			const columns = Arr.isArray(component.columns) ? component.columns.length : 1;
			const rows = component.rows ?? WIREFRAME_DEFAULT_TABLE_ROWS;
			// A table too narrow for its columns repeats each header beside its row's value.
			return 2 + columns + rows * (2 * columns + 1);
		}
		case "tabs":
			return 2 * items + 2;
		case "nav":
			return items + 2;
		case "list":
			return 2 * items + 2;
		case "text":
			return component.text ? 1 : (component.lines ?? WIREFRAME_DEFAULT_TEXT_LINES);
		case "chart":
			return 12;
		case "image":
			return 6;
		case "modal":
		case "select":
			return 5;
		case "input":
		case "textarea":
		case "search":
		case "checkbox":
		case "radio":
		case "toggle":
		case "card":
			return 4;
		default:
			return 3;
	}
}

function getWireframeValidationIssues(diagram: WireframeDiagram): WireframeValidationIssue[] {
	const sizeIssue = inputSizeIssue(diagram);
	if (sizeIssue) return [sizeIssue];
	const issues: WireframeValidationIssue[] = [];
	const push = (code: WireframeValidationIssueCode, path: string, message: string, hint: string) =>
		issues.push({ code, path, message, hint });
	const { screens } = diagram;
	const ids = new Set<string>();
	Arr.forEach(screens, (screen, index) => {
		const path = `screens.[${index}]`;
		if (Str.includes(":")(screen.id))
			push(
				"invalid_screen_id",
				`${path}.id`,
				`Screen id "${screen.id}" contains a colon.`,
				"Use a short id without colons, such as login or checkout.",
			);
		if (ids.has(screen.id))
			push(
				"duplicate_screen_id",
				`${path}.id`,
				`Screen id "${screen.id}" is used more than once.`,
				"Give each screen a unique id.",
			);
		ids.add(screen.id);
		if (Str.trim(screen.name).length > WIREFRAME_MAX_LABEL_LENGTH)
			push(
				"wireframe_text_too_long",
				`${path}.name`,
				`The name of screen "${screen.id}" is longer than ${WIREFRAME_MAX_LABEL_LENGTH} characters.`,
				`Shorten the name to at most ${WIREFRAME_MAX_LABEL_LENGTH} characters.`,
			);
		if (screen.children.length === 0)
			push(
				"empty_wireframe_screen",
				`${path}.children`,
				`Screen "${screen.id}" has no components.`,
				"Give each screen the components the request describes.",
			);
		if (screen.align === "between")
			push(
				"invalid_wireframe_option",
				`${path}.align`,
				`Screen "${screen.id}" sets align "between", which only spreads a row.`,
				'A screen\'s content stacks down; use align "start", "center" or "end".',
			);
	});
	let elements = screens.length;
	const visit = (
		components: readonly WireframeComponent[],
		prefix: string,
		screen: string,
	): void => {
		for (const [index, component] of components.entries()) {
			const path = `${prefix}.children.[${index}]`;
			elements += wireframeElementEstimate(component);
			validateComponent(component, path, push);
			const { target } = component;
			if (target !== undefined && (component.type === "button" || component.type === "link")) {
				if (!ids.has(target))
					push(
						"unknown_wireframe_target",
						`${path}.target`,
						`The ${component.type} at ${path} opens "${target}", which is not a screen.`,
						`Set target to the id of the screen it opens: ${Arr.join(
							Arr.map([...ids].slice(0, 6), (id) => `"${id}"`),
							", ",
						)}.`,
					);
				else if (target === screen)
					push(
						"unknown_wireframe_target",
						`${path}.target`,
						`The ${component.type} at ${path} opens its own screen.`,
						"Set target to another screen, or omit it.",
					);
			}
			if (component.children) visit(component.children, path, screen);
		}
	};
	for (const [index, screen] of screens.entries())
		visit(screen.children, `screens.[${index}]`, screen.id);
	if (elements > WIREFRAME_MAX_ELEMENTS)
		push(
			"wireframe_too_large",
			"screens",
			"This wireframe draws more than one scene holds.",
			"Use fewer table rows and columns, list items or screens.",
		);
	return issues.slice(0, WIREFRAME_MAX_ISSUES);
}

type IssueSink = (
	code: WireframeValidationIssueCode,
	path: string,
	message: string,
	hint: string,
) => void;

function validateComponent(component: WireframeComponent, path: string, push: IssueSink): void {
	const name = `The ${component.type} at ${path}`;
	optionIssues(component, path, push);
	textLengthIssues(component, path, name, push);
	missingTextIssues(component, path, name, push);
	itemIssues(component, path, name, push);
	countIssues(component, path, name, push);
	columnIssues(component, path, name, push);
	arrangementIssues(component, path, name, push);
}

function optionIssues(component: WireframeComponent, path: string, push: IssueSink): void {
	const { type } = component;
	for (const [field, types] of Rec.toEntries(OPTION_TYPES))
		if (component[field as keyof WireframeComponent] !== undefined && !types.has(type))
			push(
				"invalid_wireframe_option",
				`${path}.${field}`,
				`A ${type} takes no ${field}.`,
				OPTION_HINTS[field] ?? `Remove ${field}; it applies only to ${Arr.join([...types], ", ")}.`,
			);
}

function textLengthIssues(
	component: WireframeComponent,
	path: string,
	name: string,
	push: IssueSink,
): void {
	const { type } = component;
	const long = (field: "text" | "label" | "title" | "placeholder" | "value", limit: number) => {
		const value = component[field];
		if (value !== undefined && Str.trim(value).length > limit)
			push(
				"wireframe_text_too_long",
				`${path}.${field}`,
				`${name} has a ${field} longer than ${limit} characters.`,
				`Shorten the ${field} to at most ${limit} characters.`,
			);
	};
	long(
		"text",
		type === "text"
			? WIREFRAME_MAX_TEXT_LENGTH
			: type === "heading"
				? WIREFRAME_MAX_HEADING_LENGTH
				: WIREFRAME_MAX_LABEL_LENGTH,
	);
	long("label", WIREFRAME_MAX_LABEL_LENGTH);
	long("title", WIREFRAME_MAX_LABEL_LENGTH);
	long("placeholder", WIREFRAME_MAX_LABEL_LENGTH);
	long("value", WIREFRAME_MAX_LABEL_LENGTH);
}

function missingTextIssues(
	component: WireframeComponent,
	path: string,
	name: string,
	push: IssueSink,
): void {
	const { type, items } = component;
	const required = (field: "text" | "label", what: string) => {
		if (component[field] === undefined)
			push(
				"missing_wireframe_text",
				`${path}.${field}`,
				`${name} has no ${field}.`,
				`Give the ${type} ${what} as ${field}.`,
			);
	};
	if (type === "heading" || type === "link" || type === "badge" || type === "button")
		required("text", "the words it shows");
	if (CHECKED_TYPES.has(type)) required("label", "the option it sets");
	if (
		(type === "tabs" || type === "nav" || type === "breadcrumbs" || type === "list") &&
		(items === undefined || items.length === 0)
	)
		push(
			"missing_wireframe_text",
			`${path}.items`,
			`${name} has no items.`,
			`List the ${type === "list" ? "items" : type === "breadcrumbs" ? "pages of the trail" : type} it shows as items.`,
		);
}

function itemIssues(
	component: WireframeComponent,
	path: string,
	name: string,
	push: IssueSink,
): void {
	const { items } = component;
	if (items !== undefined) {
		if (items.length > WIREFRAME_MAX_ITEMS)
			push(
				"wireframe_too_large",
				`${path}.items`,
				`${name} lists ${items.length} items; at most ${WIREFRAME_MAX_ITEMS} read at once.`,
				`Keep at most ${WIREFRAME_MAX_ITEMS} items.`,
			);
		Arr.forEach(items, (item, index) => {
			if (Str.trim(item).length > WIREFRAME_MAX_LABEL_LENGTH)
				push(
					"wireframe_text_too_long",
					`${path}.items.[${index}]`,
					`Item ${index + 1} of ${Str.toLowerCase(name)} is longer than ${WIREFRAME_MAX_LABEL_LENGTH} characters.`,
					`Shorten each item to at most ${WIREFRAME_MAX_LABEL_LENGTH} characters.`,
				);
		});
	}
	if (component.active !== undefined && items !== undefined && !items.includes(component.active))
		push(
			"invalid_wireframe_option",
			`${path}.active`,
			`${name} marks "${component.active}" active, which is not one of its items.`,
			"Set active to one of items, word for word.",
		);
}

function countIssues(
	component: WireframeComponent,
	path: string,
	name: string,
	push: IssueSink,
): void {
	if (component.level !== undefined && (component.level < 1 || component.level > 3))
		push(
			"invalid_wireframe_option",
			`${path}.level`,
			`Heading level ${component.level} is out of range.`,
			"Use level 1 for the page title, 2 for a section and 3 below that.",
		);
	const range = (field: "lines" | "rows", max: number) => {
		const value = component[field];
		if (value !== undefined && (value < 1 || value > max))
			push(
				value > max ? "wireframe_too_large" : "invalid_wireframe_option",
				`${path}.${field}`,
				`${name} asks for ${value} ${field}.`,
				`Use 1 to ${max} ${field}.`,
			);
	};
	range("lines", WIREFRAME_MAX_ROWS);
	range("rows", WIREFRAME_MAX_ROWS);
}

function columnIssues(
	component: WireframeComponent,
	path: string,
	name: string,
	push: IssueSink,
): void {
	const { type, columns } = component;
	if (type === "grid") {
		if (typeof columns !== "number")
			push(
				"invalid_wireframe_option",
				`${path}.columns`,
				`${name} has no column count.`,
				`Set columns to how many children sit side by side, 1 to ${WIREFRAME_MAX_GRID_COLUMNS}.`,
			);
		else if (columns < 1 || columns > WIREFRAME_MAX_GRID_COLUMNS)
			push(
				"invalid_wireframe_option",
				`${path}.columns`,
				`${name} asks for ${columns} columns.`,
				`Use 1 to ${WIREFRAME_MAX_GRID_COLUMNS} columns; more children wrap onto new rows.`,
			);
	}
	if (type === "table") {
		if (columns === undefined || typeof columns === "number" || columns.length === 0)
			push(
				"missing_wireframe_text",
				`${path}.columns`,
				`${name} has no column headers.`,
				'List the table\'s column headers as columns: ["Order", "Customer", "Total"].',
			);
		else {
			if (columns.length > WIREFRAME_MAX_TABLE_COLUMNS)
				push(
					"wireframe_too_large",
					`${path}.columns`,
					`${name} has ${columns.length} columns.`,
					`Keep at most ${WIREFRAME_MAX_TABLE_COLUMNS} columns.`,
				);
			Arr.forEach(columns, (header, index) => {
				if (Str.trim(header).length > WIREFRAME_MAX_LABEL_LENGTH)
					push(
						"wireframe_text_too_long",
						`${path}.columns.[${index}]`,
						`Column ${index + 1} of ${Str.toLowerCase(name)} has a header longer than ${WIREFRAME_MAX_LABEL_LENGTH} characters.`,
						`Shorten each header to at most ${WIREFRAME_MAX_LABEL_LENGTH} characters.`,
					);
			});
		}
	}
}

function arrangementIssues(
	component: WireframeComponent,
	path: string,
	name: string,
	push: IssueSink,
): void {
	const { type } = component;
	if (
		(type === "row" || type === "column" || type === "grid") &&
		(component.children?.length ?? 0) === 0
	)
		push(
			"empty_wireframe_container",
			`${path}.children`,
			`${name} has no children.`,
			`A ${type} only arranges its children; give it some or remove it.`,
		);
	if (component.align === "between" && type !== "row" && type !== "header" && type !== "footer")
		push(
			"invalid_wireframe_option",
			`${path}.align`,
			`${name} sets align "between", which only spreads a row, header or footer.`,
			'Use align "start", "center" or "end" in a column.',
		);
}

export class WireframeValidationError extends Schema.TaggedError<
	WireframeValidationError,
	{
		readonly brand: unique symbol;
	}
>()("WireframeValidationError", {
	message: Schema.String,
	issues: Schema.Array(WireframeValidationIssue),
}) {
	static fromIssues(issues: readonly WireframeValidationIssue[]): WireframeValidationError {
		return WireframeValidationError.make({
			issues,
			message: Option.match(Arr.head(issues), {
				onNone: () => "Wireframe failed semantic validation.",
				onSome: (issue) => issue.message,
			}),
		});
	}
}

export function validateWireframeDiagram(
	diagram: WireframeDiagram,
): Result.Result<WireframeDiagram, WireframeValidationError> {
	const issues = getWireframeValidationIssues(diagram);
	return issues.length > 0
		? Result.fail(WireframeValidationError.fromIssues(issues))
		: Result.succeed(diagram);
}

export function parseWireframeDiagram(
	input: unknown,
): Result.Result<WireframeDiagram, Schema.SchemaError | WireframeValidationError> {
	const sizeIssue = inputSizeIssue(input);
	if (sizeIssue) return Result.fail(WireframeValidationError.fromIssues([sizeIssue]));
	return Result.flatMap(
		Schema.decodeUnknownResult(WireframeDiagram, { errors: "all" })(input),
		validateWireframeDiagram,
	);
}

/** Refuse oversized/deep unknown trees before recursive aliases or Schema decoding. */
export function inputSizeIssue(input: unknown): WireframeValidationIssue | undefined {
	if (!Predicate.isObject(input)) return undefined;
	const issue = (path: string, message: string, hint: string): WireframeValidationIssue => ({
		code: "wireframe_too_large",
		path,
		message,
		hint,
	});
	const screens = take({ ...input }, ["screens", "pages", "views", "frames"], true);
	if (Arr.isArray(screens) && screens.length > WIREFRAME_MAX_SCREENS)
		return issue(
			"screens",
			`A wireframe holds at most ${WIREFRAME_MAX_SCREENS} screens; this one has ${screens.length}.`,
			"Draw each flow as its own wireframe, or keep the screens the request names.",
		);
	let count = 0;
	const visit = (
		items: unknown,
		depth: number,
		path: string,
	): WireframeValidationIssue | undefined => {
		if (!Arr.isArray(items)) return undefined;
		for (const [index, item] of items.entries()) {
			count += 1;
			if (count > WIREFRAME_MAX_COMPONENTS)
				return issue(
					"screens",
					`A wireframe holds at most ${WIREFRAME_MAX_COMPONENTS} components.`,
					"Keep the components the request names, or split the screens into separate wireframes.",
				);
			if (depth > WIREFRAME_MAX_DEPTH)
				return issue(
					`${path}.[${index}]`,
					`Components nest more than ${WIREFRAME_MAX_DEPTH} levels deep.`,
					"Drop wrapper rows and columns that hold a single child.",
				);
			if (!Predicate.isObject(item)) continue;
			const children = take({ ...item }, CHILDREN_KEYS, true);
			const rawType =
				item["type"] ?? item["component"] ?? item["widget"] ?? item["element"] ?? item["kind"];
			const type = typeof rawType === "string" ? squash(rawType) : "";
			const container = CONTAINERS.has(alias(TYPE_ALIASES, type) ?? type);
			const nested = visit(
				children ?? (container ? item["items"] : undefined),
				depth + 1,
				`${path}.[${index}].children`,
			);
			if (nested) return nested;
		}
		return undefined;
	};
	if (Arr.isArray(screens)) {
		for (const [index, screen] of screens.entries()) {
			if (!Predicate.isObject(screen)) continue;
			const result = visit(
				take({ ...screen }, CHILDREN_KEYS, true),
				1,
				`screens.[${index}].children`,
			);
			if (result) return result;
		}
	} else if (screens === undefined) {
		const top = Arr.findFirst(["children", "components", "elements", "layout", "body"], (key) =>
			Arr.isArray(input[key]),
		);
		if (Option.isSome(top)) return visit(input[top.value], 1, "screens.[0].children");
	}
	return undefined;
}
