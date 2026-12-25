import { createExcalidrawFile, ExcalidrawScene } from "@sketchi/drawing/excalidraw";
import { withNativeArrowLabels } from "@sketchi/drawing/svg";
import { Effect, Schema } from "effect";
import { Command, Component } from "effect/ui";
import { HtmlFiles } from "effect/ui/html";

function drawingFile(drawing: ExcalidrawScene, name: string): File {
	const contents = createExcalidrawFile(withNativeArrowLabels(drawing));
	// @effect-diagnostics-next-line globalJson:off -- The file is this exact text.
	return new File([JSON.stringify(contents, null, 2)], `${name}.excalidraw`, {
		type: "application/vnd.excalidraw+json",
	});
}

/** Downloads a drawing as it is on the canvas, not as it is stored. */
export const DownloadDrawing = Command.make(
	"DownloadDrawing",
	{ args: { drawing: ExcalidrawScene, name: Schema.String } },
	({ drawing, name }) =>
		Effect.as(
			Effect.suspend(() => HtmlFiles.download(drawingFile(drawing, name))),
			Component.noop,
		),
);
