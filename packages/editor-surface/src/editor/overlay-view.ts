import type { Html } from "effect/ui/html";

import { bindableAt } from "../scene/hit-test";
import { canResize } from "../scene/scene-edits";
import {
	angleOf,
	type Box,
	boxOf,
	customShapeOf,
	drawnBoxOf,
	type DrawingScene,
	elementById,
	isArrow,
	isFrame,
	isLine,
	middleOfBox,
	routeOf,
	type SceneElement,
	stringOr,
	unionOf,
} from "../scene/scene-elements";
import type { Gesture, Position } from "./editor-model";
import { placedBox, spanBetween } from "./gesture-edits";
import { resizeHandles, SELECTION_GAP } from "./selection-handles";

const rectangle = ({ height, width, x, y }: Box, gap = 0) => ({
	height: `${height + 2 * gap}`,
	width: `${width + 2 * gap}`,
	x: `${x - gap}`,
	y: `${y - gap}`,
});

const line = (points: readonly Position[]) => points.map(({ x, y }) => `${x},${y}`).join(" ");

const turnOf = (element: SceneElement) => {
	const { x, y } = middleOfBox(boxOf(element));
	const angle = angleOf(element);
	return angle === 0 ? {} : { transform: `rotate(${(angle * 180) / Math.PI} ${x} ${y})` };
};

const isOutlined = (element: SceneElement) =>
	isArrow(element) || (isLine(element) && customShapeOf(element) !== "polygon");

const Knob = <M>(h: Html.H<M>, at: Position, zoom: number, className: string) =>
	h.circle
		.class(`sketchi-editor-knob ${className}`)
		.attrs({ cx: `${at.x}`, cy: `${at.y}`, r: `${5 / zoom}`, "stroke-width": `${1.5 / zoom}` });

const ResizeKnobs = <M>(h: Html.H<M>, element: SceneElement, zoom: number) =>
	resizeHandles(boxOf(element), zoom).map(({ at, edges }) =>
		Knob(h, at, zoom, `sketchi-editor-knob--${edges.y + 1}${edges.x + 1}`),
	);

const SelectionMarks = <M>(
	h: Html.H<M>,
	scene: DrawingScene,
	selection: readonly string[],
	zoom: number,
) => {
	const elements = selection.flatMap((id) => elementById(scene, id) ?? []);
	const width = { "stroke-width": `${1.5 / zoom}` };
	const gap = SELECTION_GAP / zoom;
	const outlines = elements.map((element) =>
		isOutlined(element)
			? h.polyline
					.key(element.id)
					.class("sketchi-editor-selected-line")
					.attrs({ points: line(routeOf(element)), "stroke-width": `${8 / zoom}` })
			: h.rect
					.key(element.id)
					.class("sketchi-editor-selected-box")
					.attrs({
						...rectangle(boxOf(element), gap),
						...width,
						...turnOf(element),
						rx: `${3 / zoom}`,
					}),
	);
	const [only, ...others] = elements;
	if (!only) return [];
	if (others.length > 0)
		return [
			...outlines,
			h.rect
				.key("group")
				.class("sketchi-editor-selected-group")
				.attrs({
					...rectangle(unionOf(elements.map(drawnBoxOf))!, 2 * gap),
					...width,
					"stroke-dasharray": `${5 / zoom} ${4 / zoom}`,
				}),
		];
	if (canResize(only)) return [...outlines, ...ResizeKnobs(h, only, zoom)];
	if (!isArrow(only)) return outlines;
	const route = routeOf(only);
	return [
		...outlines,
		...[route[0], route.at(-1)].flatMap((at) =>
			at ? [Knob(h, at, zoom, "sketchi-editor-knob--end")] : [],
		),
	];
};

const NewShape = <M>(h: Html.H<M>, shape: string, box: Box) => {
	const { x, y } = middleOfBox(box);
	if (shape === "ellipse")
		return h.ellipse.attrs({
			cx: `${x}`,
			cy: `${y}`,
			rx: `${box.width / 2}`,
			ry: `${box.height / 2}`,
		});
	if (shape === "diamond")
		return h.polygon.attr(
			"points",
			line([
				{ x, y: box.y },
				{ x: box.x + box.width, y },
				{ x, y: box.y + box.height },
				{ x: box.x, y },
			]),
		);
	return h.rect.attrs(rectangle(box));
};

const GestureMarks = <M>(h: Html.H<M>, scene: DrawingScene, gesture: Gesture, zoom: number) => {
	const width = { "stroke-width": `${1.5 / zoom}` };
	if (gesture._tag === "Sweeping" && gesture.isMoved)
		return h.rect
			.class("sketchi-editor-sweep")
			.attrs({ ...rectangle(spanBetween(gesture.from, gesture.to)), ...width });
	if (gesture._tag === "Placing" && gesture.isMoved)
		return h.g
			.class("sketchi-editor-new-mark")
			.attrs(width)
			.children(NewShape(h, gesture.shape, placedBox(gesture.from, gesture.to)));
	if (gesture._tag !== "Connecting" && gesture._tag !== "Reconnecting") return undefined;
	const connector =
		gesture._tag === "Reconnecting" ? elementById(scene, gesture.connectorId) : undefined;
	const source = gesture._tag === "Connecting" ? elementById(scene, gesture.sourceId) : undefined;
	const route = connector ? routeOf(connector) : [];
	const from =
		gesture._tag === "Reconnecting"
			? route.at(gesture.end === "start" ? -1 : 0)
			: source && middleOfBox(boxOf(source));
	const overId = bindableAt(scene, gesture.to, SELECTION_GAP / zoom);
	const over = overId === undefined ? undefined : elementById(scene, overId);
	return h.g
		.class("sketchi-editor-new-mark")
		.attrs(width)
		.children(
			source && h.rect.attrs(rectangle(boxOf(source), SELECTION_GAP / zoom)),
			over && over !== source && h.rect.attrs(rectangle(boxOf(over), SELECTION_GAP / zoom)),
			from && h.polyline.attr("points", line([from, gesture.to])),
		);
};

/** Selection outlines, handles and drag previews, drawn over the drawing at a constant size. */
export const OverlayView = <M>(
	h: Html.H<M>,
	scene: DrawingScene,
	selection: readonly string[],
	gesture: Gesture,
	zoom: number,
) => {
	const frames = scene.elements.filter(isFrame);
	return h.g.class("sketchi-editor-overlay").children(
		frames.map((frame) =>
			h.svgText
				.key(frame.id)
				.class("sketchi-editor-frame-name")
				.attrs({
					"font-size": `${14 / zoom}`,
					x: `${boxOf(frame).x}`,
					y: `${boxOf(frame).y - 6 / zoom}`,
				})
				.children(stringOr(frame["name"], "Frame")),
		),
		h.g(SelectionMarks(h, scene, selection, zoom)),
		GestureMarks(h, scene, gesture, zoom),
	);
};
