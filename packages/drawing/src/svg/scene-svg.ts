import type { ExcalidrawElement, ExcalidrawScene } from "../excalidraw/scene";
import { fnv1a32 } from "../hash";
import { type DrawnElement, isDrawnElement, type Point } from "./drawn-element";
import {
	type Bounds,
	boundsOf,
	elementBounds,
	lineLabelCenter,
	turningPoint,
} from "./element-bounds";
import { cornerRadius, elementStrokes, isTransparent } from "./element-strokes";
import { restoredElements } from "./restored-elements";
import { handTextWidth, textLines } from "./text-lines";

const FRAME_STROKE = "#bbbbbb";
const FRAME_RADIUS = 8;

const FRAME_NAME = { color: "#999999", gap: 3, lineHeight: 1.25, size: 14 };
const TITLE = { baseline: 24, color: "#1b1b1f", height: 64, sidePadding: 20, size: 24 };
const DEFAULT_PADDING = 20;
/* Excalidraw's dark theme inverts the page, and photos a second time to keep their colors. */
const DARK_PAGE = "invert(93%) hue-rotate(180deg)";
const DARK_PHOTO = "invert(100%) hue-rotate(180deg) saturate(1.25)";

export interface SceneSvgOptions {
	/** The page color, instead of the scene's own. */
	readonly backgroundColor?: string;
	readonly darkMode?: boolean;
	/** `@font-face` rules to embed, for a file that must look the same without Sketchi's fonts. */
	readonly fontCss?: string;
	readonly padding?: number;
	/** Drawn centered above the drawing. */
	readonly title?: string;
}

export interface SceneSvg {
	readonly height: number;
	readonly markup: (scale?: number) => string;
	readonly width: number;
}

type Attributes = Readonly<Record<string, number | string | undefined>>;

const escaped = (text: string) =>
	text
		// oxlint-disable-next-line no-control-regex -- XML has no way to write most control characters.
		.replaceAll(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/gu, "")
		.replaceAll(/[&<>"]/gu, (character) => `&#${character.codePointAt(0)};`);

function tag(name: string, attributes: Attributes, children = ""): string {
	const written = Object.entries(attributes)
		.flatMap(([key, value]) => (value === undefined ? [] : ` ${key}="${escaped(`${value}`)}"`))
		.join("");
	return children === "" ? `<${name}${written}/>` : `<${name}${written}>${children}</${name}>`;
}

interface Page {
	readonly byId: ReadonlyMap<string, DrawnElement>;
	readonly darkMode: boolean;
	readonly files: Readonly<Record<string, unknown>>;
	readonly offset: Point;
	readonly paper: string;
}

const isFrame = ({ type }: DrawnElement) => type === "frame" || type === "magicframe";
const isLine = ({ points, type }: DrawnElement) => points !== undefined && type !== "freedraw";

function labelOf(element: DrawnElement, page: Page): DrawnElement | undefined {
	const id = element.boundElements?.find(({ type }) => type === "text")?.id;
	return id === undefined ? undefined : page.byId.get(id);
}

function frameOf({ frameId }: DrawnElement, page: Page): DrawnElement | undefined {
	const frame = frameId ? page.byId.get(frameId) : undefined;
	return frame && isFrame(frame) ? frame : undefined;
}

const partId = (part: string, element: DrawnElement) => `${part}-${fnv1a32(element.id, "hex")}`;
const within = (id: string, children: string) => tag("g", { "clip-path": `url(#${id})` }, children);

function placement(element: DrawnElement, { offset }: Page): string {
	const move = `translate(${element.x + offset[0]} ${element.y + offset[1]})`;
	if (!element.angle) return move;
	return `${move} rotate(${(element.angle * 180) / Math.PI} ${turningPoint(element).join(" ")})`;
}

function textMarkup(element: DrawnElement): string {
	return textLines(element)
		.filter(({ words }) => words.trim() !== "")
		.map(({ attributes, words }) =>
			tag("text", { ...attributes, "xml:space": "preserve" }, escaped(words)),
		)
		.join("");
}

function strokesMarkup(element: DrawnElement, paper: string): string {
	return elementStrokes(element, paper)
		.filter(({ fill, stroke }) =>
			[fill, stroke].some((color) => color !== "none" && !isTransparent(color)),
		)
		.map(({ d, dash, fill, fillRule, stroke, strokeWidth }) =>
			tag("path", {
				d,
				fill,
				"fill-rule": fillRule,
				stroke,
				"stroke-dasharray": dash,
				"stroke-width": stroke === "none" ? undefined : strokeWidth,
			}),
		)
		.join("");
}

function embeddedImage(element: DrawnElement, { files }: Page): string | undefined {
	const file = element.fileId === undefined ? undefined : files[element.fileId];
	const dataUrl =
		typeof file === "object" && file !== null && "dataURL" in file ? file.dataURL : undefined;
	return typeof dataUrl === "string" && dataUrl.startsWith("data:image/") ? dataUrl : undefined;
}

function imageMarkup(element: DrawnElement, page: Page): string {
	const href = embeddedImage(element, page);
	if (href === undefined) return "";
	const { crop, height, roundness, scale = [1, 1], width } = element;
	const [flipX, flipY] = scale;
	const whole = {
		height: crop ? (height * crop.naturalHeight) / crop.height : height,
		width: crop ? (width * crop.naturalWidth) / crop.width : width,
	};
	const inverted = page.darkMode && !href.startsWith("data:image/svg+xml");
	const image = tag("image", {
		...whole,
		filter: inverted ? DARK_PHOTO : undefined,
		href,
		preserveAspectRatio: "none",
		transform:
			flipX === 1 && flipY === 1
				? undefined
				: `translate(${width / 2} ${height / 2}) scale(${flipX} ${flipY}) translate(${-width / 2} ${-height / 2})`,
		x: crop ? (-crop.x * whole.width) / crop.naturalWidth : undefined,
		y: crop ? (-crop.y * whole.height) / crop.naturalHeight : undefined,
	});
	if (!crop && roundness === null) return image;
	const id = partId("image", element);
	const radius = cornerRadius(Math.min(width, height), element);
	return `${tag("clipPath", { id }, tag("rect", { height, rx: radius, width }))}${within(id, image)}`;
}

function shapeMarkup(element: DrawnElement, page: Page): string {
	if (element.type === "text") return textMarkup(element);
	if (element.type === "image") return imageMarkup(element, page);
	if (isFrame(element))
		return tag("rect", {
			fill: "none",
			height: element.height,
			rx: FRAME_RADIUS,
			stroke: FRAME_STROKE,
			"stroke-width": 2,
			width: element.width,
		});
	return strokesMarkup(element, page.paper);
}

/** Cuts a line where its label sits, so the words stay readable on any paper. */
function cutForLabel(line: DrawnElement, markup: string, page: Page): string {
	const label = labelOf(line, page);
	if (!label) return markup;
	const id = partId("label", line);
	const [offsetX, offsetY] = page.offset;
	const box = ({ bottom, left, right, top }: Bounds, reach: number) => {
		const [x, y] = [left + offsetX - reach, top + offsetY - reach];
		return `M${x} ${y}h${right - left + reach * 2}v${bottom - top + reach * 2}h${left - right - reach * 2}Z`;
	};
	const hole = {
		bottom: label.y + label.height,
		left: label.x,
		right: label.x + label.width,
		top: label.y,
	};
	const path = tag("path", {
		"clip-rule": "evenodd",
		d: `${box(unionOf([elementBounds(line), hole]), 100)}${box(hole, 0)}`,
	});
	return `${tag("clipPath", { id }, path)}${within(id, markup)}`;
}

function elementMarkup(element: DrawnElement, page: Page): string {
	const content = shapeMarkup(element, page);
	if (content === "") return "";
	const frame = frameOf(element, page);
	const opacity = isFrame(element) ? 1 : ((frame?.opacity ?? 100) * element.opacity) / 10_000;
	const strokes = element.type !== "text" && element.type !== "image" && !isFrame(element);
	const drawn = tag(
		"g",
		{
			...(opacity === 1
				? {}
				: element.type === "image"
					? { opacity }
					: { "fill-opacity": opacity, "stroke-opacity": opacity }),
			"stroke-linecap": strokes ? "round" : undefined,
			transform: placement(element, page),
		},
		content,
	);
	const cut = isLine(element) ? cutForLabel(element, drawn, page) : drawn;
	return frame ? within(partId("frame", frame), cut) : cut;
}

function unionOf(bounds: readonly Bounds[]): Bounds {
	if (bounds.length === 0) return { bottom: 0, left: 0, right: 0, top: 0 };
	return boundsOf(
		bounds.flatMap(({ bottom, left, right, top }): Point[] => [
			[left, top],
			[right, bottom],
		]),
	);
}

/** Excalidraw places a line's label by the line, whatever position the label itself stores. */
function withPlacedLabels(elements: readonly DrawnElement[]): DrawnElement[] {
	const lines = new Map(elements.filter(isLine).map((element) => [element.id, element]));
	return elements.map((element) => {
		const line = element.containerId ? lines.get(element.containerId) : undefined;
		if (element.type !== "text" || !line) return element;
		const [x, y] = lineLabelCenter(line, element.labelPosition);
		return { ...element, x: x - element.width / 2, y: y - element.height / 2 };
	});
}

function frameNames(elements: readonly DrawnElement[]): DrawnElement[] {
	return elements.filter(isFrame).flatMap((frame) => {
		const text = frame.name ?? "Frame";
		if (text === "") return [];
		const height = FRAME_NAME.size * FRAME_NAME.lineHeight;
		return [
			{
				...frame,
				id: `${frame.id}:name`,
				type: "text",
				y: frame.y - FRAME_NAME.gap - height,
				width: Math.ceil(handTextWidth(text, FRAME_NAME.size)),
				height,
				boundElements: null,
				fontFamily: 5,
				fontSize: FRAME_NAME.size,
				lineHeight: FRAME_NAME.lineHeight,
				opacity: 100,
				strokeColor: FRAME_NAME.color,
				text,
				textAlign: "left" as const,
			},
		];
	});
}

/** Draws a label right after its container, as Excalidraw does. */
function paintingOrder(elements: readonly DrawnElement[], page: Page): DrawnElement[] {
	return elements.flatMap((element) => {
		if (element.type === "text" && element.containerId && page.byId.has(element.containerId))
			return [];
		const label = labelOf(element, page);
		return label ? [element, label] : [element];
	});
}

function pageColor({ appState }: ExcalidrawScene): string {
	const color = appState["viewBackgroundColor"];
	return typeof color === "string" ? color : "#ffffff";
}

export function sceneSvg(scene: ExcalidrawScene, options: SceneSvgOptions = {}): SceneSvg {
	const { darkMode = false, fontCss, padding = DEFAULT_PADDING, title } = options;
	const paper = options.backgroundColor ?? pageColor(scene);
	const restored: readonly ExcalidrawElement[] = restoredElements(scene.elements);
	const drawn = withPlacedLabels(restored.filter(isDrawnElement));
	const elements = [...drawn, ...frameNames(drawn)];
	const frames = drawn.filter(isFrame);
	const frameIds = new Set(frames.map(({ id }) => id));
	const covered = unionOf(
		elements
			.filter(({ frameId }) => !frameId || !frameIds.has(frameId))
			.map((element) => elementBounds(element)),
	);
	const drawingWidth = covered.right - covered.left + padding * 2;
	const titleWidth =
		title === undefined ? 0 : handTextWidth(title, TITLE.size) + TITLE.sidePadding * 2;
	const titleHeight = title === undefined ? 0 : TITLE.height;
	const width = Math.max(drawingWidth, titleWidth);
	const height = covered.bottom - covered.top + padding * 2 + titleHeight;
	const page: Page = {
		byId: new Map(elements.map((element) => [element.id, element])),
		darkMode,
		files: scene.files ?? {},
		offset: [
			padding - covered.left + (width - drawingWidth) / 2,
			padding - covered.top + titleHeight,
		],
		paper,
	};
	const clips = frames.map((frame) =>
		tag(
			"clipPath",
			{ id: partId("frame", frame) },
			tag("rect", {
				height: frame.height,
				rx: FRAME_RADIUS,
				transform: placement(frame, page),
				width: frame.width,
			}),
		),
	);
	const body = [
		...(fontCss === undefined ? [] : [`<style>${fontCss}</style>`]),
		...(clips.length > 0 ? [tag("defs", {}, clips.join(""))] : []),
		tag("rect", { fill: paper, height, width }),
		...paintingOrder(elements, page).map((element) => elementMarkup(element, page)),
		...(title === undefined
			? []
			: [
					tag(
						"text",
						{
							fill: TITLE.color,
							"font-family": "Excalifont, cursive",
							"font-size": TITLE.size,
							"text-anchor": "middle",
							x: width / 2,
							"xml:space": "preserve",
							y: TITLE.height - TITLE.baseline,
						},
						escaped(title),
					),
				]),
	].join("");
	return {
		height,
		markup: (scale = 1) =>
			tag(
				"svg",
				{
					xmlns: "http://www.w3.org/2000/svg",
					filter: darkMode ? DARK_PAGE : undefined,
					height: height * scale,
					viewBox: `0 0 ${width} ${height}`,
					width: width * scale,
				},
				body,
			),
		width,
	};
}
