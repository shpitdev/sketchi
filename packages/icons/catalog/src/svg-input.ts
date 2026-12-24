import * as Effect from "effect/Effect";
import * as Xml from "effect/encoding/Xml";
import * as Result from "effect/Result";
import * as Stream from "effect/Stream";

export const SVG_INPUT_MAX_BYTES = 1024 * 1024;
const SVG_INPUT_MAX_ELEMENTS = 20_000;
/** Real drawings nest a handful of groups; this many is a file built to exhaust a parser. */
const SVG_INPUT_MAX_DEPTH = 32;

export interface SvgViewBox {
	readonly minX: number;
	readonly minY: number;
	readonly width: number;
	readonly height: number;
}

interface SanitizedSvg {
	readonly svg: string;
	readonly viewBox: SvgViewBox;
	readonly colors: readonly string[];
}

type SvgInputIssue =
	| "svg_too_large"
	| "malformed_svg"
	| "not_svg"
	| "svg_without_size"
	| "svg_too_complex"
	| "empty_svg";

export type SanitizeSvgResult =
	| { readonly ok: true; readonly value: SanitizedSvg }
	| { readonly ok: false; readonly issue: SvgInputIssue; readonly message: string };

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const XLINK_NAMESPACE = "http://www.w3.org/1999/xlink";

const ALLOWED_ELEMENTS = new Set([
	"svg",
	"g",
	"path",
	"rect",
	"circle",
	"ellipse",
	"line",
	"polyline",
	"polygon",
	"defs",
	"linearGradient",
	"radialGradient",
	"stop",
	"clipPath",
	"mask",
	"pattern",
	"symbol",
	"use",
	"style",
	"text",
	"tspan",
	"image",
]);
const UNWRAPPED_ELEMENTS = new Set(["a", "switch"]);
const DRAWN_ELEMENTS = new Set([
	"path",
	"rect",
	"circle",
	"ellipse",
	"line",
	"polyline",
	"polygon",
	"text",
	"tspan",
]);
const REFERENCED_CONTAINERS = new Set([
	"defs",
	"clipPath",
	"mask",
	"pattern",
	"symbol",
	"linearGradient",
	"radialGradient",
]);

const ALLOWED_ATTRIBUTES = new Set([
	"id",
	"class",
	"style",
	"d",
	"x",
	"y",
	"x1",
	"y1",
	"x2",
	"y2",
	"cx",
	"cy",
	"r",
	"rx",
	"ry",
	"fx",
	"fy",
	"fr",
	"dx",
	"dy",
	"width",
	"height",
	"points",
	"viewBox",
	"preserveAspectRatio",
	"transform",
	"fill",
	"fill-opacity",
	"fill-rule",
	"stroke",
	"stroke-width",
	"stroke-linecap",
	"stroke-linejoin",
	"stroke-miterlimit",
	"stroke-dasharray",
	"stroke-dashoffset",
	"stroke-opacity",
	"opacity",
	"clip-path",
	"clip-rule",
	"mask",
	"offset",
	"stop-color",
	"stop-opacity",
	"gradientUnits",
	"gradientTransform",
	"spreadMethod",
	"patternUnits",
	"patternContentUnits",
	"patternTransform",
	"maskUnits",
	"maskContentUnits",
	"mask-type",
	"clipPathUnits",
	"display",
	"visibility",
	"color",
	"font-family",
	"font-size",
	"font-weight",
	"font-style",
	"text-anchor",
	"dominant-baseline",
	"letter-spacing",
	"textLength",
	"lengthAdjust",
	"paint-order",
	"vector-effect",
	"shape-rendering",
	"href",
	"xlink:href",
	"xml:space",
]);

const LOCAL_REFERENCE = /^#[\w.:-]+$/u;
const EMBEDDED_RASTER = /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=\s]+$/iu;
const EXTERNAL_URL = /url\(\s*(?!['"]?#)[^)]*\)/giu;
const UNSAFE_CSS =
	/@import[^;]*;?|@font-face\s*\{[^}]*\}|expression\s*\(|behavior\s*:|-moz-binding/giu;

type SvgChild = Xml.Element | string;

function styleText(node: Xml.Element): string {
	return node.children.filter((child) => typeof child === "string").join("");
}

function safeCss(value: string): string {
	return value.replace(UNSAFE_CSS, "").replace(EXTERNAL_URL, "none");
}

function safeAttributes({ name: tag, attributes }: Xml.Element): Record<string, string> {
	const kept: Record<string, string> = {};
	for (const [name, value] of Object.entries(attributes)) {
		if (!ALLOWED_ATTRIBUTES.has(name)) continue;
		if (name === "href" || name === "xlink:href") {
			const target = value.trim();
			if (LOCAL_REFERENCE.test(target) || (tag === "image" && EMBEDDED_RASTER.test(target))) {
				kept["href"] = target;
			}
			continue;
		}
		const cleaned = name === "style" ? safeCss(value) : value.replace(EXTERNAL_URL, "none");
		if (cleaned.trim()) kept[name] = cleaned;
	}
	return kept;
}

function sanitizeChildren(
	nodes: readonly SvgChild[],
	state: { elements: number },
	kept: SvgChild[] = [],
): SvgChild[] {
	for (const node of nodes) {
		if (typeof node === "string") {
			kept.push(node);
			continue;
		}
		const { name } = node;
		if (UNWRAPPED_ELEMENTS.has(name)) {
			sanitizeChildren(node.children, state, kept);
			continue;
		}
		if (!ALLOWED_ELEMENTS.has(name)) continue;
		state.elements += 1;
		if (state.elements > SVG_INPUT_MAX_ELEMENTS) return kept;
		const attributes = safeAttributes(node);
		if (name === "image" && attributes["href"] === undefined) continue;
		const children =
			name === "style" ? [safeCss(styleText(node))] : sanitizeChildren(node.children, state);
		kept.push({ name, attributes, children });
	}
	return kept;
}

function parseNumbers(value: string | undefined): number[] {
	return (value ?? "")
		.trim()
		.split(/[\s,]+/u)
		.filter(Boolean)
		.map(Number);
}

function lengthOf(value: string | undefined): number | undefined {
	const match = /^\s*([0-9]*\.?[0-9]+)\s*(px)?\s*$/u.exec(value ?? "");
	return match ? Number(match[1]) : undefined;
}

function rootViewBox(attributes: Record<string, string>): SvgViewBox | undefined {
	const values = parseNumbers(attributes["viewBox"]);
	if (
		values.length === 4 &&
		values.every((value) => Number.isFinite(value)) &&
		(values[2] ?? 0) > 0 &&
		(values[3] ?? 0) > 0
	) {
		const [minX = 0, minY = 0, width = 0, height = 0] = values;
		return { minX, minY, width, height };
	}
	const width = lengthOf(attributes["width"]);
	const height = lengthOf(attributes["height"]);
	return width && height ? { minX: 0, minY: 0, width, height } : undefined;
}

export function sanitizeSvg(source: string): SanitizeSvgResult {
	if (new TextEncoder().encode(source).byteLength > SVG_INPUT_MAX_BYTES) {
		return {
			ok: false,
			issue: "svg_too_large",
			message: `The SVG exceeds ${SVG_INPUT_MAX_BYTES / 1024} KB.`,
		};
	}
	if (/<!DOCTYPE|<!ENTITY/iu.test(source)) {
		return {
			ok: false,
			issue: "malformed_svg",
			message: "The SVG declares a DOCTYPE or entities, which are not accepted.",
		};
	}
	const parsed = Stream.make(source).pipe(
		Stream.pipeThroughChannel(Xml.decodeString({ maxDepth: SVG_INPUT_MAX_DEPTH })),
		Stream.pipeThroughChannelOrFail(Xml.elements(["svg"])),
		Stream.runCollect,
		Effect.result,
		Effect.runSync,
	);
	if (Result.isFailure(parsed)) {
		if (parsed.failure.kind === "Limit") {
			return {
				ok: false,
				issue: "svg_too_complex",
				message: `The SVG nests elements more than ${SVG_INPUT_MAX_DEPTH} levels deep.`,
			};
		}
		return { ok: false, issue: "malformed_svg", message: "The SVG is not well-formed XML." };
	}
	const [root] = parsed.success;
	if (!root) {
		return { ok: false, issue: "not_svg", message: "The file has no <svg> root element." };
	}
	const viewBox = rootViewBox(root.attributes);
	if (!viewBox) {
		return {
			ok: false,
			issue: "svg_without_size",
			message: "The SVG has neither a viewBox nor a numeric width and height.",
		};
	}
	const state = { elements: 0 };
	const children = sanitizeChildren(root.children, state);
	if (state.elements > SVG_INPUT_MAX_ELEMENTS) {
		return {
			ok: false,
			issue: "svg_too_complex",
			message: `The SVG has more than ${SVG_INPUT_MAX_ELEMENTS} elements.`,
		};
	}
	if (!hasDrawing(children)) {
		return { ok: false, issue: "empty_svg", message: "The SVG draws nothing." };
	}
	const tree: Xml.Element = {
		name: "svg",
		children,
		attributes: {
			xmlns: SVG_NAMESPACE,
			"xmlns:xlink": XLINK_NAMESPACE,
			...safeAttributes(root),
			viewBox: `${viewBox.minX} ${viewBox.minY} ${viewBox.width} ${viewBox.height}`,
			width: String(viewBox.width),
			height: String(viewBox.height),
		},
	};
	const encoded = Stream.fromArray(Xml.toEvents(tree)).pipe(
		Stream.pipeThroughChannel(Xml.encodeString()),
		Stream.mkString,
		Effect.result,
		Effect.runSync,
	);
	if (Result.isFailure(encoded)) {
		return {
			ok: false,
			issue: "svg_too_complex",
			message: "The SVG could not be rewritten safely.",
		};
	}
	return { ok: true, value: { svg: encoded.success, viewBox, colors: svgPaintColors(tree) } };
}

function hasDrawing(nodes: readonly SvgChild[]): boolean {
	return nodes.some((node) => {
		if (typeof node === "string" || REFERENCED_CONTAINERS.has(node.name)) return false;
		return (
			DRAWN_ELEMENTS.has(node.name) ||
			node.name === "use" ||
			node.name === "image" ||
			hasDrawing(node.children)
		);
	});
}

const NAMED_COLORS: Readonly<Record<string, string>> = {
	black: "#000000",
	white: "#ffffff",
	red: "#ff0000",
	green: "#008000",
	lime: "#00ff00",
	blue: "#0000ff",
	yellow: "#ffff00",
	orange: "#ffa500",
	purple: "#800080",
	gray: "#808080",
	grey: "#808080",
	navy: "#000080",
	teal: "#008080",
	silver: "#c0c0c0",
	maroon: "#800000",
	fuchsia: "#ff00ff",
	aqua: "#00ffff",
};

function hex2(value: number): string {
	return Math.max(0, Math.min(255, Math.round(value)))
		.toString(16)
		.padStart(2, "0");
}

export function normalizeCssColor(value: string | undefined): string | undefined {
	const color = value
		?.trim()
		.toLowerCase()
		.replace(/\s*!important$/u, "");
	if (!color || color === "none" || color === "transparent") return undefined;
	if (color === "currentcolor") return "#000000";
	const named = NAMED_COLORS[color];
	if (named) return named;
	const hex = /^#([0-9a-f]{3,8})$/u.exec(color)?.[1];
	if (hex && [3, 4, 6, 8].includes(hex.length)) {
		const full =
			hex.length <= 4
				? [...hex.slice(0, 3)].map((digit) => digit + digit).join("")
				: hex.slice(0, 6);
		return `#${full}`;
	}
	const rgb = /^rgba?\(([^)]*)\)$/u.exec(color)?.[1];
	if (rgb) {
		const channels = rgb
			.split(/[\s,/]+/u)
			.filter(Boolean)
			.slice(0, 3)
			.map((channel) =>
				channel.endsWith("%")
					? (Number.parseFloat(channel) / 100) * 255
					: Number.parseFloat(channel),
			);
		if (channels.length === 3 && channels.every((channel) => Number.isFinite(channel))) {
			return `#${channels.map(hex2).join("")}`;
		}
	}
	return undefined;
}

function declarations(style: string | undefined): Record<string, string> {
	const result: Record<string, string> = {};
	for (const declaration of (style ?? "").split(";")) {
		const colon = declaration.indexOf(":");
		if (colon <= 0) continue;
		result[declaration.slice(0, colon).trim().toLowerCase()] = declaration.slice(colon + 1).trim();
	}
	return result;
}

function cssRules(tree: Xml.Element): Map<string, Record<string, string>> {
	const rules = new Map<string, Record<string, string>>();
	const visit = (node: SvgChild) => {
		if (typeof node === "string") return;
		if (node.name === "style") {
			const text = styleText(node);
			for (const match of text.matchAll(/([^{}]+)\{([^}]*)\}/gu)) {
				const body = declarations(match[2]);
				for (const selector of (match[1] ?? "").split(",")) {
					const key = selector.trim();
					if (key) rules.set(key, { ...rules.get(key), ...body });
				}
			}
			return;
		}
		node.children.forEach(visit);
	};
	visit(tree);
	return rules;
}

interface Paint {
	readonly fill: string | undefined;
	readonly stroke: string | undefined;
	readonly currentColor: string | undefined;
	readonly inheritedOpacity: number;
	readonly fillOpacity: number;
	readonly strokeOpacity: number;
}

function opacityValue(value: string | undefined): number | undefined {
	if (value === undefined) return undefined;
	const number = value.trim().endsWith("%")
		? Number.parseFloat(value) / 100
		: Number.parseFloat(value);
	return Number.isFinite(number) ? Math.max(0, Math.min(1, number)) : undefined;
}

function overPaper(color: string, alpha: number): string {
	if (alpha >= 1) return color;
	const channels = [1, 3, 5].map((start) => Number.parseInt(color.slice(start, start + 2), 16));
	return `#${channels.map((channel) => hex2(channel * alpha + 255 * (1 - alpha))).join("")}`;
}

function svgPaintColors(tree: Xml.Element): string[] {
	const rules = cssRules(tree);
	const gradients = new Map<string, { readonly color: string; readonly alpha: number }[]>();
	const collectGradients = (node: SvgChild) => {
		if (typeof node === "string") return;
		if (node.name === "linearGradient" || node.name === "radialGradient") {
			const id = node.attributes["id"];
			const stops = node.children.flatMap((stop) => {
				if (typeof stop === "string") return [];
				const { attributes } = stop;
				const style = declarations(attributes["style"]);
				const color = normalizeCssColor(style["stop-color"] ?? attributes["stop-color"]);
				const alpha = opacityValue(style["stop-opacity"] ?? attributes["stop-opacity"]) ?? 1;
				return color ? [{ color, alpha }] : [];
			});
			if (id) gradients.set(id, stops);
		}
		node.children.forEach(collectGradients);
	};
	collectGradients(tree);

	const counts = new Map<string, number>();
	const count = (value: string | undefined, currentColor: string | undefined, alpha: number) => {
		if (!value || alpha <= 0) return;
		const paint =
			value.trim().toLowerCase() === "currentcolor" ? (currentColor ?? "#000000") : value;
		const reference = /^url\(\s*['"]?#([^'")]+)['"]?\s*\)/u.exec(paint.trim())?.[1];
		const color = normalizeCssColor(paint);
		const stops = reference ? (gradients.get(reference) ?? []) : color ? [{ color, alpha: 1 }] : [];
		for (const stop of stops) {
			if (stop.alpha <= 0) continue;
			const seen = overPaper(stop.color, stop.alpha * alpha);
			counts.set(seen, (counts.get(seen) ?? 0) + 1);
		}
	};
	const visit = (node: SvgChild, inherited: Paint) => {
		if (typeof node === "string") return;
		const { name: tag, attributes } = node;
		if (REFERENCED_CONTAINERS.has(tag) || tag === "style") return;
		const classRules = (attributes["class"] ?? "")
			.split(/\s+/u)
			.filter(Boolean)
			.map((name) => rules.get(`.${name}`) ?? {});
		// CSS precedence: element, then class, then id selectors, then the inline style.
		const element = Object.assign(
			{},
			rules.get(tag) ?? {},
			...classRules,
			attributes["id"] ? (rules.get(`#${attributes["id"]}`) ?? {}) : {},
			declarations(attributes["style"]),
		);
		const color = element["color"] ?? attributes["color"];
		const opacity = (name: string) => opacityValue(element[name] ?? attributes[name]);
		const paint: Paint = {
			fill: element["fill"] ?? attributes["fill"] ?? inherited.fill,
			stroke: element["stroke"] ?? attributes["stroke"] ?? inherited.stroke,
			currentColor:
				color === undefined || color.trim().toLowerCase() === "currentcolor"
					? inherited.currentColor
					: (normalizeCssColor(color) ?? inherited.currentColor),
			inheritedOpacity: inherited.inheritedOpacity * (opacity("opacity") ?? 1),
			fillOpacity: opacity("fill-opacity") ?? inherited.fillOpacity,
			strokeOpacity: opacity("stroke-opacity") ?? inherited.strokeOpacity,
		};
		if (DRAWN_ELEMENTS.has(tag) && tag !== "tspan") {
			if (tag !== "line" && tag !== "polyline") {
				count(
					paint.fill ?? "#000000",
					paint.currentColor,
					paint.inheritedOpacity * paint.fillOpacity,
				);
			}
			count(paint.stroke, paint.currentColor, paint.inheritedOpacity * paint.strokeOpacity);
		}
		node.children.forEach((child) => visit(child, paint));
	};
	visit(tree, {
		fill: undefined,
		stroke: undefined,
		currentColor: undefined,
		inheritedOpacity: 1,
		fillOpacity: 1,
		strokeOpacity: 1,
	});
	return [...counts.entries()]
		.sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
		.map(([color]) => color);
}
