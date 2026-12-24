import { type DrawnElement, drawnElements, elementStrokes, textLines } from "@sketchi/drawing/svg";
import type { Html } from "effect/ui/html";

import {
	angleOf,
	backgroundOf,
	type Box,
	boxOf,
	containerIdOf,
	type DrawingScene,
	frameIdOf,
	isArrow,
	isFrame,
	labelOf,
	middleOfBox,
	numberOr,
	type SceneElement,
	stringOr,
} from "../scene/scene-elements";
import type { ElementMotion } from "./redraw";

const FRAME_STROKE = "#bbbbbb";
const LABEL_GAP = 5;
const FAR = 100_000;

const DrawnText = <M>(h: Html.H<M>, element: DrawnElement) =>
	textLines(element).map(({ attributes, words }) => h.svgText.attrs(attributes).children(words));

const singleStrokes = (d: string) => d.split(/(?=M)/);

const DrawnStrokes = <M>(h: Html.H<M>, element: DrawnElement, paper: string, arrives: boolean) =>
	elementStrokes(element, paper).flatMap((path) => {
		const drawsIn = arrives && !path.dash && path.fill === "none";
		return (drawsIn ? singleStrokes(path.d) : [path.d]).map((d) =>
			h.path.attrs({
				// One unit long whatever its size, so one dash pattern in canvas.css draws any stroke.
				...(drawsIn ? { pathLength: "1" } : {}),
				d,
				fill: path.fill,
				...(path.fillRule ? { "fill-rule": path.fillRule } : {}),
				stroke: path.stroke,
				"stroke-width": `${path.strokeWidth}`,
				...(path.dash ? { "stroke-dasharray": path.dash } : {}),
			}),
		);
	});

interface ImageCrop extends Box {
	readonly naturalHeight: number;
	readonly naturalWidth: number;
}

function cropOf(element: SceneElement): ImageCrop | undefined {
	const crop = element["crop"];
	if (typeof crop !== "object" || crop === null) return undefined;
	const side = (key: string) => numberOr(Reflect.get(crop, key), 0);
	const found = {
		height: side("height"),
		naturalHeight: side("naturalHeight"),
		naturalWidth: side("naturalWidth"),
		width: side("width"),
		x: side("x"),
		y: side("y"),
	};
	return found.width > 0 && found.height > 0 && found.naturalWidth > 0 ? found : undefined;
}

const DrawnImage = <M>(h: Html.H<M>, element: SceneElement, url: string) => {
	const { height, width } = boxOf(element);
	const [flipX, flipY] = Array.isArray(element["scale"]) ? element["scale"] : [1, 1];
	const crop = cropOf(element);
	const image = h.image
		.class("sketchi-editor-image")
		.attrs({ href: url, preserveAspectRatio: "none" });
	return h.g
		.attr(
			"transform",
			`translate(${flipX === -1 ? width : 0} ${flipY === -1 ? height : 0}) scale(${flipX === -1 ? -1 : 1} ${flipY === -1 ? -1 : 1})`,
		)
		.children(
			crop
				? h.svg
						.attrs({
							height: `${height}`,
							preserveAspectRatio: "none",
							viewBox: `${crop.x} ${crop.y} ${crop.width} ${crop.height}`,
							width: `${width}`,
						})
						.children(
							image.attrs({ height: `${crop.naturalHeight}`, width: `${crop.naturalWidth}` }),
						)
				: image.attrs({ height: `${height}`, width: `${width}` }),
		);
};

/** Stands in for what this editor keeps but cannot show, such as a web page or a missing image. */
const Placeholder = <M>(h: Html.H<M>, element: SceneElement) => {
	const { height, width } = boxOf(element);
	const name = stringOr(element["link"], element.type === "image" ? "Missing image" : element.type);
	const size = Math.min(16, height / 2, (width / Math.max(1, name.length)) * 1.6);
	return [
		h.rect.class("sketchi-editor-placeholder").attrs({ height: `${height}`, width: `${width}` }),
		h.svgText
			.class("sketchi-editor-placeholder-name")
			.attrs({ "font-size": `${size}`, x: `${width / 2}`, y: `${height / 2 + size / 3}` })
			.children(name),
	];
};

const contents = <M>(
	h: Html.H<M>,
	element: SceneElement,
	paper: string,
	imageUrl: string,
	arrives: boolean,
) => {
	const drawn = drawnOf(element);
	if (element.type === "image" && imageUrl !== "") return DrawnImage(h, element, imageUrl);
	if (isFrame(element))
		return h.rect.attrs({
			height: `${boxOf(element).height}`,
			width: `${boxOf(element).width}`,
			fill: "none",
			rx: "8",
			stroke: FRAME_STROKE,
			"stroke-width": "2",
		});
	if (!drawn || !PAINTED.has(element.type)) return Placeholder(h, element);
	return element.type === "text" ? DrawnText(h, drawn) : DrawnStrokes(h, drawn, paper, arrives);
};

const PAINTED = new Set(["arrow", "diamond", "ellipse", "freedraw", "line", "rectangle", "text"]);

const drawnBefore = new WeakMap<SceneElement, DrawnElement | null>();

function drawnOf(element: SceneElement): DrawnElement | null {
	const known = drawnBefore.get(element);
	if (known !== undefined) return known;
	const drawn = drawnElements([element])[0] ?? null;
	drawnBefore.set(element, drawn);
	return drawn;
}

const placeOf = (element: SceneElement) => {
	const [x, y] = [numberOr(element["x"], 0), numberOr(element["y"], 0)];
	const angle = angleOf(element);
	const moved = `translate(${x} ${y})`;
	if (angle === 0) return moved;
	const middle = middleOfBox(boxOf(element));
	return `${moved} rotate(${(angle * 180) / Math.PI} ${middle.x - x} ${middle.y - y})`;
};

/** Everything but the label's own box, so an arrow does not run through its words. */
const aroundLabel = (label: Box) =>
	`M${-FAR} ${-FAR}H${FAR}V${FAR}H${-FAR}ZM${label.x - LABEL_GAP} ${label.y - LABEL_GAP}h${label.width + 2 * LABEL_GAP}v${label.height + 2 * LABEL_GAP}h${-label.width - 2 * LABEL_GAP}z`;

const Drawn = <M>(
	h: Html.H<M>,
	element: SceneElement,
	paper: string,
	imageUrl: string,
	frameClip: string,
	labelClip: string,
	label: SceneElement | null,
	arrivesAfter: number | null,
	slide: string,
) => {
	const shape = h.g
		.attrs({
			"data-element": element.id,
			opacity: `${numberOr(element["opacity"], 100) / 100}`,
			transform: placeOf(element),
		})
		.children(contents(h, element, paper, imageUrl, arrivesAfter !== null));
	const parted = label
		? [
				h.clipPath
					.attr("id", labelClip)
					.children(h.path.attrs({ "clip-rule": "evenodd", d: aroundLabel(boxOf(label)) })),
				h.g.attr("clip-path", `url(#${labelClip})`).children(shape),
			]
		: [shape];
	return h.g
		.key(element.id)
		.class(arrivesAfter !== null && "sketchi-editor-arriving")
		.style(arrivesAfter === null ? {} : { "--sketchi-editor-arrives-after": `${arrivesAfter}ms` })
		.attrs({
			...(frameClip === "" ? {} : { "clip-path": `url(#${frameClip})` }),
			...(slide === "" ? {} : { transform: slide }),
		})
		.children(parted);
};

function imageUrlOf({ files }: DrawingScene, { fileId }: SceneElement): string {
	const file =
		typeof fileId === "string" && Object.hasOwn(files, fileId) ? files[fileId] : undefined;
	const url = typeof file === "object" && file !== null ? Reflect.get(file, "dataURL") : undefined;
	return typeof url === "string" && url.startsWith("data:image/") ? url : "";
}

const Leaving = <M>(h: Html.H<M>, element: SceneElement, paper: string) =>
	h.g
		.key(element.id)
		.attr("transform", placeOf(element))
		.children(contents(h, element, paper, "", false));

/** Paints a drawing the way Excalidraw does, from the elements it stores, but for the hidden one. */
export const DrawingView = <M>(
	h: Html.H<M>,
	scene: DrawingScene,
	hiddenId: string | undefined,
	leaving: readonly SceneElement[],
	motionOf: (element: SceneElement) => ElementMotion,
) => {
	const { elements } = scene;
	const numbers = new Map(elements.map((element, index) => [element.id, index]));
	const frames = elements.filter(isFrame);
	const frameIds = new Set(frames.map(({ id }) => id));
	const clipOf = (element: SceneElement) => {
		const frameId = frameIdOf(element);
		return frameId !== undefined && frameIds.has(frameId)
			? h.id("frame", numbers.get(frameId))
			: "";
	};
	const labelOn = (element: SceneElement) => {
		const label = isArrow(element) ? labelOf(scene, element.id) : undefined;
		return label && containerIdOf(label) === element.id ? label : null;
	};
	return h.g.class("sketchi-editor-drawing").children(
		h.defs(
			frames.map((frame) => {
				const { height, width, x, y } = boxOf(frame);
				return h.clipPath
					.key(frame.id)
					.attr("id", h.id("frame", numbers.get(frame.id)))
					.children(h.rect.attrs({ height: `${height}`, width: `${width}`, x: `${x}`, y: `${y}` }));
			}),
		),
		leaving.length > 0 &&
			h.g
				.key("leaving")
				.class("sketchi-editor-leaving")
				.children(leaving.map((element) => h.lazy(Leaving, element, backgroundOf(scene)))),
		h.g.key("present").children(
			elements.map((element) => {
				const { arrivesAfter, slide } = motionOf(element);
				return h.lazy(
					Drawn,
					element.id === hiddenId ? { ...element, opacity: 0 } : element,
					backgroundOf(scene),
					element.type === "image" ? imageUrlOf(scene, element) : "",
					clipOf(element),
					isArrow(element) ? h.id("label", numbers.get(element.id)) : "",
					labelOn(element),
					arrivesAfter,
					slide,
				);
			}),
		),
	);
};
