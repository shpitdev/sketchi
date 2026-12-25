import type { ExcalidrawScene } from "@sketchi/drawing/excalidraw";
import { Effect } from "effect";
import { Component } from "effect/ui";
import type { Html } from "effect/ui/html";

export const LoadedCanvas = Component.lazy("DrawingCanvas", () =>
	import("./drawing-canvas").then((module) => module.DrawingCanvas),
);

/** Fetches the canvas ahead of the drawing it will show. */
export const preloadCanvas = Effect.ignore(Effect.tryPromise(() => LoadedCanvas.preload()));

export const DrawingCanvas = <M>(
	h: Html.H<M>,
	{
		key,
		onChanged,
		...props
	}: Component.Props<typeof LoadedCanvas> & {
		readonly key?: string;
		readonly onChanged?: (drawing: ExcalidrawScene) => M;
	},
) =>
	LoadedCanvas(h, {
		key,
		props,
		onEmit: { Changed: ({ drawing }) => onChanged?.(drawing) },
		fallback: ({ _tag }) =>
			h.section.class("sketchi-excalidraw-scene-canvas").children(
				h.p
					.class("sketchi-excalidraw-scene-canvas__loading")
					.attr("role", _tag === "Failure" ? "alert" : undefined)
					.children(_tag === "Failure" ? "Canvas unavailable" : "Loading canvas"),
			),
	});
