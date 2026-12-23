import type { CanvasSpec } from "@sketchi/drawing";
import type { Html } from "effect/ui/html";

import { type Box, elementById } from "../drawing/canvas-edits";
import { elementBox, nodeAt, unionOf } from "../drawing/hit-test";
import { placedBox, spanBetween } from "./gesture-edits";
import { resizeHandles, SELECTION_GAP } from "./selection-handles";
import type { Gesture, Position } from "./workspace-model";

const rectangle = ({ height, width, x, y }: Box, gap = 0) => ({
	height: `${height + 2 * gap}`,
	width: `${width + 2 * gap}`,
	x: `${x - gap}`,
	y: `${y - gap}`,
});

const line = (points: readonly Position[]) => points.map(({ x, y }) => `${x},${y}`).join(" ");

const middleOfBox = (box: Box): Position => ({
	x: box.x + box.width / 2,
	y: box.y + box.height / 2,
});

const Knob = <M>(h: Html.H<M>, at: Position, zoom: number, className: string) =>
	h.circle
		.class(`editor-knob ${className}`)
		.attrs({ cx: `${at.x}`, cy: `${at.y}`, r: `${5 / zoom}`, "stroke-width": `${1.5 / zoom}` });

const SelectionMarks = <M>(
	h: Html.H<M>,
	canvas: CanvasSpec,
	selection: readonly string[],
	zoom: number,
) => {
	const elements = selection.flatMap((id) => elementById(canvas, id) ?? []);
	const width = { "stroke-width": `${1.5 / zoom}` };
	const gap = SELECTION_GAP / zoom;
	const outlines = elements.map((element) =>
		element.type === "arrow" || element.type === "line"
			? h.polyline
					.key(element.id)
					.class("editor-selected-line")
					.attrs({ points: line(element.points), "stroke-width": `${8 / zoom}` })
			: h.rect
					.key(element.id)
					.class("editor-selected-box")
					.attrs({ ...rectangle(elementBox(element), gap), ...width, rx: `${3 / zoom}` }),
	);
	const [only, ...others] = elements;
	if (!only) return [];
	if (others.length > 0)
		return [
			...outlines,
			h.rect
				.key("group")
				.class("editor-selected-group")
				.attrs({
					...rectangle(unionOf(elements.map(elementBox))!, 2 * gap),
					...width,
					"stroke-dasharray": `${5 / zoom} ${4 / zoom}`,
				}),
		];
	if (only.type === "node")
		return [
			...outlines,
			...resizeHandles(only, zoom).map(({ at, edges }) =>
				Knob(h, at, zoom, `editor-knob--${edges.y + 1}${edges.x + 1}`),
			),
		];
	if (only.type !== "arrow") return outlines;
	return [
		...outlines,
		Knob(h, only.points[0], zoom, "editor-knob--end"),
		Knob(h, only.points.at(-1)!, zoom, "editor-knob--end"),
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

const GestureMarks = <M>(h: Html.H<M>, canvas: CanvasSpec, gesture: Gesture, zoom: number) => {
	const width = { "stroke-width": `${1.5 / zoom}` };
	if (gesture._tag === "Sweeping" && gesture.isMoved)
		return h.rect
			.class("editor-sweep")
			.attrs({ ...rectangle(spanBetween(gesture.from, gesture.to)), ...width });
	if (gesture._tag === "Placing" && gesture.isMoved)
		return h.g
			.class("editor-new-mark")
			.attrs(width)
			.children(NewShape(h, gesture.shape, placedBox(gesture.from, gesture.to)));
	if (gesture._tag !== "Connecting" && gesture._tag !== "Reconnecting") return undefined;
	const connector =
		gesture._tag === "Reconnecting" ? elementById(canvas, gesture.connectorId) : undefined;
	const source = gesture._tag === "Connecting" ? elementById(canvas, gesture.sourceId) : undefined;
	const from =
		connector?.type === "arrow"
			? gesture._tag === "Reconnecting" && gesture.end === "source"
				? connector.points.at(-1)!
				: connector.points[0]
			: source && middleOfBox(elementBox(source));
	const overId = nodeAt(canvas, gesture.to, SELECTION_GAP / zoom);
	const over = overId === undefined ? undefined : elementById(canvas, overId);
	return h.g
		.class("editor-new-mark")
		.attrs(width)
		.children(
			source && h.rect.attrs(rectangle(elementBox(source), SELECTION_GAP / zoom)),
			over && over !== source && h.rect.attrs(rectangle(elementBox(over), SELECTION_GAP / zoom)),
			from && h.polyline.attr("points", line([from, gesture.to])),
		);
};

/** Selection outlines, handles and drag previews, drawn over the drawing at a constant size. */
export const OverlayView = <M>(
	h: Html.H<M>,
	canvas: CanvasSpec,
	selection: readonly string[],
	gesture: Gesture,
	zoom: number,
) => {
	const frames = canvas.elements.filter((element) => element.type === "frame");
	return h.g.class("editor-overlay").children(
		frames.map((frame) =>
			h.svgText
				.key(frame.id)
				.class("editor-frame-name")
				.attrs({ "font-size": `${14 / zoom}`, x: `${frame.x}`, y: `${frame.y - 6 / zoom}` })
				.children(frame.name ?? "Frame"),
		),
		h.g(SelectionMarks(h, canvas, selection, zoom)),
		GestureMarks(h, canvas, gesture, zoom),
	);
};
