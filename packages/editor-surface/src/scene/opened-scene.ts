import { fnv1a32, SKETCHI_DIAGRAM_PALETTE } from "@sketchi/drawing";
import { SKETCHI_FILE_SOURCE } from "@sketchi/drawing/excalidraw";
import { Predicate, Result, Schema } from "effect";

import { withReadArrowLabels } from "./native-arrow-labels";
import { unusedId } from "./scene-edits";
import { type DrawingScene, numberOr, type SceneElement, stringOr } from "./scene-elements";

/** What opening a drawing had to leave out or could not show. */
export interface OpeningProblems {
	readonly missingImages: number;
	readonly unreadable: number;
	readonly unsafe: number;
	readonly unsupported: number;
}

export interface OpenedScene {
	readonly problems: OpeningProblems;
	readonly scene: DrawingScene;
}

type Fields = Readonly<Record<string, unknown>>;

const DRAWING_TYPES = new Set(["excalidraw", "excalidraw/clipboard", "excalidraw-api/clipboard"]);
const SHOWN_TYPES = new Set([
	"arrow",
	"diamond",
	"ellipse",
	"embeddable",
	"frame",
	"freedraw",
	"iframe",
	"image",
	"line",
	"magicframe",
	"rectangle",
	"text",
]);
const STROKES = new Set(["arrow", "freedraw", "line"]);
const LEGACY_FONTS: Readonly<Record<string, number>> = { Cascadia: 3, Helvetica: 2, Virgil: 1 };
const SAFE_IMAGE = /^data:image\/[\w.+-]+[;,]/iu;
const UNSAFE_SCHEME = /^(?:data|javascript|vbscript):/iu;
const UNSAFE_COLOR = /url\s*\(|[<>"'\\]/iu;
// oxlint-disable-next-line no-control-regex -- Browsers skip control characters inside a link's scheme, so they can hide it.
const HIDDEN = /[\u0000-\u0020\u007F-\u00A0\u200B-\u200F\u2028-\u202F\u2060\uFEFF]/gu;

function decoded(link: string): string {
	const plain = link
		.replaceAll(/&#x([\da-f]+);?/giu, (_, code: string) => codePoint(Number.parseInt(code, 16)))
		.replaceAll(/&#(\d+);?/gu, (_, code: string) => codePoint(Number(code)))
		.replaceAll(/&(?:tab|newline);/giu, "")
		.replaceAll(/&colon;/giu, ":");
	return plain.replaceAll(/%([\da-f]{2})/giu, (_, code: string) =>
		codePoint(Number.parseInt(code, 16)),
	);
}

const codePoint = (code: number) => (code <= 0x10_ff_ff ? String.fromCodePoint(code) : "");

/** A link that would run code, however its scheme is disguised. */
export function isUnsafeLink(link: string): boolean {
	let seen = link;
	for (let pass = 0; pass < 4; pass += 1) {
		if (UNSAFE_SCHEME.test(seen.replaceAll(HIDDEN, ""))) return true;
		const next = decoded(seen);
		if (next === seen) return false;
		seen = next;
	}
	return UNSAFE_SCHEME.test(seen.replaceAll(HIDDEN, ""));
}

const isFinite = (value: unknown) => Predicate.isNumber(value) && Number.isFinite(value);
const isTextOrNull = (value: unknown) => value === null || Predicate.isString(value);
const isColor = (value: unknown) => Predicate.isString(value) && !UNSAFE_COLOR.test(value);

function pointsOf(value: unknown): readonly (readonly number[])[] | undefined {
	return Array.isArray(value) &&
		value.length > 0 &&
		value.every((point) => Array.isArray(point) && isFinite(point[0]) && isFinite(point[1]))
		? value
		: undefined;
}

function roundnessOf(fields: Fields): unknown {
	const { roundness, strokeSharpness, type } = fields;
	if (Predicate.isObject(roundness) && isFinite(roundness["type"])) return roundness;
	if (roundness === null || strokeSharpness !== "round") return null;
	return { type: type === "rectangle" ? 1 : 2 };
}

/** What Excalidraw fills in for fields that older versions did not write. */
function filledFields(fields: Fields, id: string, type: string): Fields {
	const seed = fnv1a32(id, "seed");
	const keep = (key: string, isValid: (value: unknown) => boolean, fallback: unknown) =>
		isValid(fields[key]) ? {} : { [key]: fallback };
	const isRound =
		fields["roundness"] === null ||
		(Predicate.isObject(fields["roundness"]) && isFinite(fields["roundness"]["type"]));
	const common = {
		...keep("x", isFinite, 0),
		...keep("y", isFinite, 0),
		...keep("width", isFinite, 0),
		...keep("height", isFinite, 0),
		...keep("angle", isFinite, 0),
		...keep("backgroundColor", isColor, "transparent"),
		...keep("fillStyle", Predicate.isString, "hachure"),
		...keep("groupIds", Array.isArray, []),
		...keep("opacity", isFinite, 100),
		...keep("roughness", isFinite, 1),
		...(isRound ? {} : { roundness: roundnessOf(fields) }),
		...keep("seed", isFinite, seed),
		...keep("strokeColor", isColor, SKETCHI_DIAGRAM_PALETTE.ink),
		...keep(
			"strokeStyle",
			(style) => style === "solid" || style === "dashed" || style === "dotted",
			"solid",
		),
		...keep("strokeWidth", isFinite, 2),
		...keep("version", isFinite, 1),
		...keep("versionNonce", isFinite, seed),
	};
	if (type === "text") {
		const text = stringOr(fields["text"], "");
		const [size, family] = stringOr(fields["font"], "").split(" ");
		const fontSize = Number.parseInt(size ?? "", 10) || 20;
		return {
			...common,
			...keep("containerId", isTextOrNull, null),
			...keep("fontFamily", isFinite, LEGACY_FONTS[(family ?? "").replace(/[_\d].*$/u, "")] ?? 1),
			...keep("fontSize", isFinite, fontSize),
			...keep("lineHeight", isFinite, 1.25),
			...keep("originalText", Predicate.isString, text),
			...keep("text", Predicate.isString, ""),
			...keep(
				"textAlign",
				(align) => align === "left" || align === "center" || align === "right",
				"left",
			),
			...keep("verticalAlign", Predicate.isString, "top"),
		};
	}
	if (!STROKES.has(type)) return common;
	const points = pointsOf(fields["points"]);
	const isDrawable = points !== undefined && (type === "freedraw" || points.length > 1);
	const [width, height] = [numberOr(fields["width"], 0), numberOr(fields["height"], 0)];
	const placed = isDrawable
		? common
		: {
				...common,
				points:
					type === "freedraw"
						? [[0, 0]]
						: [
								[0, 0],
								[width, height],
							],
			};
	if (type === "freedraw") return placed;
	return {
		...placed,
		...keep("endArrowhead", isTextOrNull, type === "arrow" ? "arrow" : null),
		...keep("startArrowhead", isTextOrNull, null),
	};
}

/** Changes only what an older or damaged element lacks, and gives any other back as it is. */
function openedElement(raw: Fields, id: string): { element: SceneElement; unsafe: number } {
	const rawType = stringOr(raw["type"], "");
	const type = rawType === "draw" ? "line" : rawType;
	const { backgroundColor, link, strokeColor } = raw;
	const isRefused = Predicate.isString(link) && isUnsafeLink(link);
	const colors = [backgroundColor, strokeColor].filter(
		(color) => Predicate.isString(color) && !isColor(color),
	).length;
	const fields: Fields = {
		...filledFields({ ...raw, type }, id, type),
		...(raw["id"] === id ? {} : { id }),
		...(rawType === type ? {} : { type }),
		...(isRefused ? { link: null } : {}),
	};
	const element: SceneElement = { ...raw, id, type };
	return {
		element: Object.keys(fields).length === 0 && isElement(raw) ? raw : { ...element, ...fields },
		unsafe: (isRefused ? 1 : 0) + colors,
	};
}

const isElement = (raw: Fields): raw is SceneElement =>
	Predicate.isString(raw["id"]) && raw["id"] !== "" && Predicate.isString(raw["type"]);

export function openedScene(drawing: {
	readonly appState?: unknown;
	readonly elements: readonly unknown[];
	readonly files?: unknown;
}): OpenedScene {
	let [unreadable, unsafe, unsupported] = [0, 0, 0];
	const taken = new Set<string>();
	const elements: SceneElement[] = [];
	for (const raw of drawing.elements) {
		if (!Predicate.isObject(raw) || !Predicate.isString(raw["type"]) || raw["type"] === "") {
			unreadable += 1;
			continue;
		}
		if (raw["isDeleted"] === true || raw["type"] === "selection") continue;
		const id = unusedId(taken, stringOr(raw["id"], "") || "element");
		taken.add(id);
		const opened = openedElement(raw, id);
		unsafe += opened.unsafe;
		if (!SHOWN_TYPES.has(opened.element.type)) unsupported += 1;
		elements.push(opened.element);
	}

	const given = Predicate.isObject(drawing.files) ? drawing.files : {};
	const isImage = (file: unknown) =>
		Predicate.isObject(file) &&
		Predicate.isString(file["dataURL"]) &&
		SAFE_IMAGE.test(file["dataURL"]);
	const refused = Object.keys(given).filter((id) => !isImage(given[id]));
	const files =
		refused.length === 0
			? given
			: Object.fromEntries(Object.entries(given).filter(([, file]) => isImage(file)));
	const missingImages = elements.filter(
		({ fileId, type }) =>
			type === "image" && !(Predicate.isString(fileId) && Object.hasOwn(files, fileId)),
	).length;
	const appState = Predicate.isObject(drawing.appState) ? drawing.appState : {};
	const background = appState["viewBackgroundColor"];
	const isPlain = background === undefined || isColor(background);
	return {
		problems: { missingImages, unreadable, unsafe, unsupported },
		scene: {
			appState: isPlain
				? appState
				: { ...appState, viewBackgroundColor: SKETCHI_DIAGRAM_PALETTE.card },
			elements,
			files,
		},
	};
}

const counted = (count: number, one: string, many: string) =>
	count === 0 ? [] : [count === 1 ? one : `${count} ${many}`];

/** Says what opening left out, or undefined when the whole drawing came through. */
export function problemsText(problems: OpeningProblems): string | undefined {
	const lines = [
		...counted(
			problems.unreadable,
			"One damaged element was left out.",
			"damaged elements were left out.",
		),
		...counted(problems.unsafe, "One unsafe link was removed.", "unsafe links were removed."),
		...counted(
			problems.missingImages,
			"One image is missing from the file.",
			"images are missing from the file.",
		),
		...counted(
			problems.unsupported,
			"One element can't be shown here, but it is kept.",
			"elements can't be shown here, but they are kept.",
		),
	];
	return lines.length === 0 ? undefined : lines.join(" ");
}

const parsedJson = Schema.decodeUnknownResult(Schema.fromJsonString(Schema.Unknown));

/** Reads a saved Excalidraw drawing or what Excalidraw copied; undefined for any other text. */
export function readDrawing(text: string): OpenedScene | undefined {
	if (!text.trimStart().startsWith("{")) return undefined;
	const json = parsedJson(text);
	if (Result.isFailure(json) || !Predicate.isObject(json.success)) return undefined;
	const { appState, elements, files, source, type } = json.success;
	if (!Predicate.isString(type) || !DRAWING_TYPES.has(type) || !Array.isArray(elements))
		return undefined;
	const { problems, scene } = openedScene({ appState, elements, files });
	const isFromSketchi = type !== "excalidraw" || source === SKETCHI_FILE_SOURCE;
	return { problems, scene: withReadArrowLabels(scene, isFromSketchi) };
}
