import { Array as Arr, Option, Result, String as Str, Predicate } from "effect";
import { slug, uniqueId } from "../../../ids";
import {
	alias,
	chartKind,
	CHILDREN_KEYS,
	DEVICE_ALIASES,
	ITEM_KEYS,
	itemText,
	LABEL_KEYS,
	squash,
	take,
	TEXT_KEYS,
	TITLE_KEYS,
	TYPE_ALIASES,
	words,
} from "./alias-tables";
import { inputSizeIssue, WireframeValidationError } from "./validation";
import {
	CHECKED_TYPES,
	CONTAINERS,
	ITEM_TYPES,
	LABEL_TYPES,
	PLACEHOLDER_TYPES,
	TEXT_TYPES,
	WIREFRAME_COMPONENT_TYPES,
	WIREFRAME_MAX_ROWS,
} from "./wireframe-schemas";

function resolveComponent(input: unknown): unknown {
	if (!Predicate.isObject(input)) return input;
	const rest: Record<string, unknown> = { ...input };
	delete rest["id"];
	const { type, squashed } = resolveType(rest);
	const resolved: Record<string, unknown> = { type };
	if (typeof type !== "string") return { ...rest, type };
	dropRepeatedKind(type, rest);
	resolveAliasDefaults(squashed, rest, resolved);
	const container = CONTAINERS.has(type);
	resolveWords(type, container, rest, resolved);
	resolvePlaceholder(type, rest, resolved);
	resolveItems(type, rest, resolved);
	resolveChecked(type, rest, resolved);
	if (rest["enabled"] === false && rest["disabled"] === undefined) rest["disabled"] = true;
	delete rest["enabled"];
	resolveButton(type, rest, resolved);
	if (type === "heading" && typeof rest["level"] === "string") {
		const level = Number(Str.replace(/^h/iu, "")(rest["level"]));
		rest["level"] = Number.isFinite(level) ? level : rest["level"];
	}
	if (type === "table") {
		const titled = titledTable(input, rest);
		if (titled !== undefined) return titled;
		resolveTable(rest, resolved);
	}
	resolveArrangement(type, container, rest, resolved);
	return { ...rest, ...resolved };
}

function resolveType(rest: Record<string, unknown>): {
	readonly type: unknown;
	readonly squashed: string | undefined;
} {
	let raw = take(rest, ["type", "component", "widget", "element"]);
	// A chart kind written as the type is a chart of that kind.
	if (raw === undefined && typeof rest["kind"] === "string") {
		const kind = squash(rest["kind"]);
		// "kind" names the component ("column" is a layout column), or, as "line" alone, a chart.
		const component =
			(WIREFRAME_COMPONENT_TYPES as readonly string[]).includes(kind) ||
			alias(TYPE_ALIASES, kind) !== undefined;
		if (!component && chartKind(Str.replace(/chart$/u, "")(kind)) !== undefined) raw = "chart";
		else {
			raw = rest["kind"];
			delete rest["kind"];
		}
	}
	// A text styled as a heading ("variant": "heading", "style": "h2") is that heading.
	if (typeof raw === "string" && squash(raw) === "text") {
		const key = Option.getOrUndefined(
			Arr.findFirst(["variant", "style"], (name) => {
				const value = rest[name];
				if (typeof value !== "string") return false;
				const named = squash(value);
				return named === "heading" || alias(TYPE_ALIASES, named) === "heading";
			}),
		);
		if (key) {
			raw = rest[key];
			delete rest[key];
		}
	}
	const squashed = typeof raw === "string" ? squash(raw) : undefined;
	const type =
		squashed === undefined
			? raw
			: (WIREFRAME_COMPONENT_TYPES as readonly string[]).includes(squashed)
				? squashed
				: (alias(TYPE_ALIASES, squashed) ?? raw);
	return { type, squashed };
}

function dropRepeatedKind(type: string, rest: Record<string, unknown>): void {
	// "kind": "container" beside "type": "sidebar" names the component twice; the type decides.
	if (type !== "chart" && type !== "button" && typeof rest["kind"] === "string") {
		const named = squash(rest["kind"]);
		if (
			(WIREFRAME_COMPONENT_TYPES as readonly string[]).includes(named) ||
			alias(TYPE_ALIASES, named) !== undefined
		)
			delete rest["kind"];
	}
}

function resolveAliasDefaults(
	squashed: string | undefined,
	rest: Record<string, unknown>,
	resolved: Record<string, unknown>,
): void {
	if (squashed !== undefined && /^h[1-4]$/u.test(squashed) && rest["level"] === undefined)
		resolved["level"] = Math.min(3, Number(Str.slice(1)(squashed)));
	if (squashed === "barchart" || squashed === "linechart" || squashed === "piechart")
		resolved["kind"] = Str.slice(0, -"chart".length)(squashed);
	if (squashed === "cta" && rest["variant"] === undefined) resolved["variant"] = "primary";
	if (squashed === "password" && rest["label"] === undefined && rest["text"] === undefined)
		resolved["label"] = "Password";
	if (squashed === "email" && rest["label"] === undefined && rest["text"] === undefined)
		resolved["label"] = "Email";
}

function resolveWords(
	type: string,
	container: boolean,
	rest: Record<string, unknown>,
	resolved: Record<string, unknown>,
): void {
	if (container) {
		const children = take(rest, CHILDREN_KEYS, true);
		const title = take(rest, TITLE_KEYS);
		if (title !== undefined) resolved["title"] = words(title);
		// A container's items written as components are its children.
		const items = rest["items"];
		const nested = Arr.isArray(items) && Arr.some(items, Predicate.isObject) ? items : undefined;
		if (nested) delete rest["items"];
		const list = children !== undefined ? children : nested;
		if (Arr.isArray(list)) resolved["children"] = Arr.map(list, resolveComponent);
		else if (list !== undefined) resolved["children"] = list;
	} else if (TEXT_TYPES.has(type)) {
		const text = take(rest, TEXT_KEYS);
		if (text !== undefined) resolved["text"] = words(text);
	} else if (LABEL_TYPES.has(type)) {
		const label = take(rest, LABEL_KEYS);
		if (label !== undefined) resolved["label"] = words(label);
	}
}

function resolvePlaceholder(
	type: string,
	rest: Record<string, unknown>,
	resolved: Record<string, unknown>,
): void {
	if (!PLACEHOLDER_TYPES.has(type)) return;
	// A closed select draws only the option it shows.
	const value = take(
		rest,
		type === "select"
			? ["value", "selected", "active", "current", "defaultValue"]
			: ["value", "defaultValue"],
	);
	if (value !== undefined) resolved["value"] = words(value);
	if (type === "select") take(rest, ["items", "options", "choices"]);
	// A search bar has no label; whatever it says is its placeholder.
	const placeholder = take(
		rest,
		type === "search"
			? ["placeholder", "hint", "prompt", "text", "label"]
			: ["placeholder", "hint", "prompt"],
	);
	if (placeholder !== undefined) resolved["placeholder"] = words(placeholder);
}

function resolveItems(
	type: string,
	rest: Record<string, unknown>,
	resolved: Record<string, unknown>,
): void {
	if (!ITEM_TYPES.has(type)) return;
	const items = take(rest, ITEM_KEYS, true);
	if (Arr.isArray(items)) {
		resolved["items"] = Arr.map(items, itemText);
		const marked = Option.getOrUndefined(
			Arr.findFirst(
				items,
				(item) =>
					Predicate.isObject(item) &&
					(item["active"] === true || item["selected"] === true || item["current"] === true),
			),
		);
		if (marked !== undefined && rest["active"] === undefined) resolved["active"] = itemText(marked);
	} else if (items !== undefined) resolved["items"] = items;
	const active = take(rest, ["active", "selected", "current", "value", "activeTab"]);
	// An index picks its item; an index past the items, or anything else, stays for the schema to reject.
	const picked =
		typeof active === "number" && Arr.isArray(resolved["items"])
			? resolved["items"][active]
			: undefined;
	if (picked !== undefined) resolved["active"] = picked;
	else if (active !== undefined) resolved["active"] = active;
}

function resolveChecked(
	type: string,
	rest: Record<string, unknown>,
	resolved: Record<string, unknown>,
): void {
	if (!CHECKED_TYPES.has(type)) return;
	const checked = take(rest, ["checked", "selected", "on", "value", "active", "enabled"]);
	if (typeof checked === "boolean") resolved["checked"] = checked;
	else if (checked !== undefined) resolved["checked"] = checked;
}

function resolveButton(
	type: string,
	rest: Record<string, unknown>,
	resolved: Record<string, unknown>,
): void {
	if (type === "button" || type === "link") {
		const target = take(rest, [
			"target",
			"navigatesTo",
			"navigateTo",
			"goTo",
			"goesTo",
			"opens",
			"to",
			"href",
			"next",
			"screen",
		]);
		if (target !== undefined) resolved["target"] = words(target);
	}
	if (type !== "button") return;
	const variant = take(rest, ["variant", "style", "appearance", "kind", "emphasis"]);
	const primary = typeof rest["primary"] === "boolean" ? take(rest, ["primary"]) : undefined;
	if (typeof variant === "string") {
		const value = squash(variant);
		resolved["variant"] = ["primary", "filled", "solid", "cta", "main"].includes(value)
			? "primary"
			: ["secondary", "outline", "outlined", "ghost", "tertiary", "default", "text"].includes(value)
				? "secondary"
				: variant;
	} else if (variant !== undefined) resolved["variant"] = variant;
	else if (primary === true) resolved["variant"] = "primary";
}

function titledTable(input: Record<string, unknown>, rest: Record<string, unknown>): unknown {
	// A table has no title of its own; a titled one sits in a section with that title.
	const caption = take(rest, ["title", "caption", "heading", "name", "label"]);
	if (caption === undefined) return undefined;
	const {
		title: _title,
		caption: _caption,
		heading: _heading,
		name: _name,
		label: _label,
		...table
	} = input;
	return {
		type: "section",
		title: words(caption),
		children: [resolveComponent({ ...table, type: "table" })],
	};
}

function resolveTable(rest: Record<string, unknown>, resolved: Record<string, unknown>): void {
	const headers = take(rest, ["columns", "headers", "fields", "cols"], true);
	if (Arr.isArray(headers)) resolved["columns"] = Arr.map(headers, itemText);
	else if (headers !== undefined) resolved["columns"] = headers;
	const rows = take(rest, ["rows", "data", "rowCount"], true);
	// "rows": "3" is three rows; "rows": "placeholder" names no count, so the table draws its default.
	const count = typeof rows === "string" ? Number(rows) : undefined;
	resolved["rows"] = Arr.isArray(rows)
		? Math.max(1, Math.min(WIREFRAME_MAX_ROWS, rows.length))
		: count === undefined
			? rows
			: Number.isInteger(count) && count > 0
				? count
				: undefined;
	if (resolved["rows"] === undefined) delete resolved["rows"];
}

function resolveArrangement(
	type: string,
	container: boolean,
	rest: Record<string, unknown>,
	resolved: Record<string, unknown>,
): void {
	if (type === "grid") {
		const columns = take(rest, ["columns", "cols", "columnCount"], true);
		const count = typeof columns === "string" ? Number(columns) : columns;
		if (columns !== undefined) resolved["columns"] = Number.isInteger(count) ? count : columns;
	}
	if (type === "chart") {
		const kind = take(rest, ["kind", "chartType", "variant"]);
		if (typeof kind === "string") {
			// A kind no wireframe chart draws leaves a plain chart placeholder rather than a failure.
			const known = chartKind(Str.replace(/chart$/u, "")(squash(kind)));
			if (known) resolved["kind"] = known;
		} else if (kind !== undefined) resolved["kind"] = kind;
	}
	if (type === "sidebar") {
		const side = take(rest, ["side", "position", "placement"]);
		if (side !== undefined) resolved["side"] = side;
	}
	if (!container) return;
	const align = take(rest, ["align", "justify", "alignment"]);
	if (typeof align === "string") {
		const value = squash(align);
		resolved["align"] =
			value === "left" || value === "top" || value === "flexstart"
				? "start"
				: value === "right" || value === "bottom" || value === "flexend"
					? "end"
					: value === "middle" || value === "centre"
						? "center"
						: value === "spacebetween" || value === "spread"
							? "between"
							: align;
	} else if (align !== undefined) resolved["align"] = align;
}

/**
 * Read the ways people write a wireframe into the canonical shape: `pages`
 * or `views` for screens, a lone screen's components at the top, `title` or
 * `label` for a screen's name, `components` or `elements` for children,
 * `phone` or `web` for a device, type names such as `paragraph`, `dialog`,
 * `dropdown` or `switch`, and each widget's words under whichever of `text`,
 * `label` or `title` it names them. A screen without an id takes one from its
 * name.
 */
function resolveWireframeShorthand(input: unknown): unknown {
	if (!Predicate.isObject(input)) return input;
	const chart: Record<string, unknown> = { ...input };
	let screens = take(chart, ["screens", "pages", "views", "frames"], true);
	// A lone screen's components at the top read as that screen; anything else there is left as written.
	const top = Option.getOrUndefined(
		Arr.findFirst(["children", "components", "elements", "layout", "body"], (key) =>
			Arr.isArray(chart[key]),
		),
	);
	if (screens === undefined && top !== undefined) {
		const children = take(chart, [top]);
		if (Arr.isArray(children)) {
			const device = take(chart, ["device", "platform", "viewport"]);
			screens = [
				{
					name: chart["title"] ?? "Screen",
					...(device === undefined ? {} : { device }),
					children,
				},
			];
		}
	}
	if (!Arr.isArray(screens)) return screens === undefined ? chart : { ...chart, screens };
	const used = new Set(
		Arr.flatMap(screens, (screen) =>
			Predicate.isObject(screen) && typeof screen["id"] === "string" ? [screen["id"]] : [],
		),
	);
	const resolvedScreens = Arr.map(screens, (screen, index) => {
		if (!Predicate.isObject(screen)) return screen;
		const rest: Record<string, unknown> = { ...screen };
		const name = words(take(rest, ["name", "title", "label"]));
		const children = take(rest, CHILDREN_KEYS, true);
		const device = take(rest, ["device", "platform", "viewport", "size", "form"]);
		const align = rest["align"];
		const deviceName =
			typeof device === "string" ? (alias(DEVICE_ALIASES, squash(device)) ?? device) : device;
		let id = rest["id"];
		if (typeof id !== "string" || id.length === 0) {
			id = uniqueId(
				slug(typeof name === "string" ? name : "", {
					normalize: "after-lowercase",
					unicode: true,
					maxLength: Infinity,
				}) || `screen-${index + 1}`,
				used,
			);
		}
		const resolvedAlign =
			typeof align === "string" ? resolveComponent({ type: "column", align }) : {};
		return {
			...rest,
			id,
			...(name === undefined ? {} : { name }),
			...(deviceName === undefined ? {} : { device: deviceName }),
			...(Predicate.isObject(resolvedAlign) && resolvedAlign["align"] !== undefined
				? { align: resolvedAlign["align"] }
				: {}),
			...(Arr.isArray(children)
				? { children: Arr.map(children, resolveComponent) }
				: children === undefined
					? {}
					: { children }),
		};
	});
	// A target written as a screen's name, or as a link to it, opens that screen. An
	// exact id wins, then an id and then a name written loosely; a loose spelling two
	// screens share stays as written, for validation to report.
	const ids = new Set<string>();
	const byId = new Map<string, string | undefined>();
	const byName = new Map<string, string | undefined>();
	const index = (map: Map<string, string | undefined>, spelling: string, id: string) =>
		map.set(spelling, map.has(spelling) && map.get(spelling) !== id ? undefined : id);
	for (const screen of resolvedScreens)
		if (Predicate.isObject(screen) && typeof screen["id"] === "string") {
			ids.add(screen["id"]);
			index(byId, squash(screen["id"]), screen["id"]);
			if (typeof screen["name"] === "string") index(byName, squash(screen["name"]), screen["id"]);
		}
	const lookup = (target: string) => {
		if (ids.has(target)) return target;
		const spelling = Str.replace(/^[#/]+/u, "")(squash(target));
		return byId.has(spelling) ? byId.get(spelling) : byName.get(spelling);
	};
	const retarget = (component: unknown): unknown => {
		if (!Predicate.isObject(component)) return component;
		const target = component["target"];
		const named = typeof target === "string" ? lookup(target) : undefined;
		const children = component["children"];
		return {
			...component,
			...(named === undefined || named === target ? {} : { target: named }),
			...(Arr.isArray(children) ? { children: Arr.map(children, retarget) } : {}),
		};
	};
	return {
		...chart,
		screens: Arr.map(resolvedScreens, (screen) =>
			Predicate.isObject(screen) && Arr.isArray(screen["children"])
				? { ...screen, children: Arr.map(screen["children"], retarget) }
				: screen,
		),
	};
}

export function prepareWireframe(input: unknown): Result.Result<unknown, WireframeValidationError> {
	if (!Predicate.isObject(input) || !("spec" in input)) return Result.succeed(input);
	const sizeIssue = inputSizeIssue(input["spec"]);
	return sizeIssue
		? Result.fail(WireframeValidationError.fromIssues([sizeIssue]))
		: Result.succeed({ ...input, spec: resolveWireframeShorthand(input["spec"]) });
}
