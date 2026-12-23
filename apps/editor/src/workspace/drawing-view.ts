import type { CanvasSpec } from "@sketchi/drawing";
import type { Html } from "effect/ui/html";

import { type DrawnElement, drawnElements } from "../drawing/drawn-element";
import { elementStrokes } from "../drawing/element-strokes";
import { excalidrawScene } from "../drawing/excalidraw-export";

/** Ascent, descent and em size of the fonts Excalidraw writes, by its font number. */
const FONTS: Readonly<Record<number, readonly [family: string, up: number, down: number]>> = {
	2: ["Liberation Sans, Arial, Helvetica, sans-serif", 1577 / 2048, 471 / 2048],
	3: ["Cascadia Code, ui-monospace, monospace", 1900 / 2048, 480 / 2048],
	5: ["Excalifont, cursive", 886 / 1000, 374 / 1000],
};
const ANCHORS = { center: "middle", left: "start", right: "end" } as const;
const FRAME_STROKE = "#bbbbbb";

const DrawnText = <M>(h: Html.H<M>, element: DrawnElement) => {
	const {
		fontFamily = 5,
		fontSize = 20,
		lineHeight = 1.25,
		text = "",
		textAlign = "left",
	} = element;
	const [family, up, down] = FONTS[fontFamily] ?? FONTS[5]!;
	const line = fontSize * lineHeight;
	const baseline = (line - fontSize * (up + down)) / 2 + fontSize * up;
	const x = { center: element.width / 2, left: 0, right: element.width }[textAlign];
	return text.split("\n").map((words, index) =>
		h.svgText
			.attrs({
				fill: element.strokeColor,
				"font-family": family,
				"font-size": `${fontSize}`,
				"text-anchor": ANCHORS[textAlign],
				x: `${x}`,
				y: `${index * line + baseline}`,
			})
			.children(words),
	);
};

const DrawnStrokes = <M>(h: Html.H<M>, element: DrawnElement, paper: string) =>
	elementStrokes(element, paper).map((path) =>
		h.path.attrs({
			d: path.d,
			fill: path.fill,
			stroke: path.stroke,
			"stroke-width": `${path.strokeWidth}`,
			...(path.dash ? { "stroke-dasharray": path.dash } : {}),
		}),
	);

const contents = <M>(h: Html.H<M>, element: DrawnElement, paper: string, imageUrl: string) => {
	const size = { height: `${element.height}`, width: `${element.width}` };
	if (element.type === "text") return DrawnText(h, element);
	if (element.type === "image") return [h.image.attrs({ ...size, href: imageUrl })];
	if (element.type === "frame")
		return [
			h.rect.attrs({ ...size, fill: "none", rx: "8", stroke: FRAME_STROKE, "stroke-width": "2" }),
		];
	return DrawnStrokes(h, element, paper);
};

const clipId = (frameId: string) => `editor-frame-${frameId.replaceAll(/[^\w-]/gu, "-")}`;

const Drawn = <M>(
	h: Html.H<M>,
	element: DrawnElement,
	paper: string,
	imageUrl: string,
	clip: string,
) => {
	const shape = h.g
		.attrs({
			"data-element": element.id,
			opacity: `${element.opacity / 100}`,
			transform: `translate(${element.x} ${element.y})`,
		})
		.children(contents(h, element, paper, imageUrl));
	return h.g
		.key(element.id)
		.attrs(clip === "" ? {} : { "clip-path": `url(#${clip})` })
		.children(shape);
};

/** Paints the same converted elements that the file and the clipboard carry. */
export const DrawingView = <M>(h: Html.H<M>, canvas: CanvasSpec) => {
	const scene = excalidrawScene(canvas);
	const elements = drawnElements(scene.elements);
	const frames = elements.filter(({ type }) => type === "frame");
	return h.g.class("editor-drawing").children(
		h.defs(
			frames.map((frame) =>
				h.clipPath
					.key(frame.id)
					.attr("id", clipId(frame.id))
					.children(
						h.rect.attrs({
							height: `${frame.height}`,
							width: `${frame.width}`,
							x: `${frame.x}`,
							y: `${frame.y}`,
						}),
					),
			),
		),
		h.g(
			elements.map((element) =>
				h.lazy(
					Drawn,
					element,
					canvas.backgroundColor,
					(element.fileId && scene.files[element.fileId]?.dataURL) ?? "",
					element.frameId ? clipId(element.frameId) : "",
				),
			),
		),
	);
};
