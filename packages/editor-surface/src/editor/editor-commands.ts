import { Effect, Schema } from "effect";
import { Command, Component } from "effect/ui";
import { Html, HtmlFiles } from "effect/ui/html";
import { FetchHttpClient } from "effect/http";

import { backgroundOf, DrawingScene } from "../scene/scene-elements";
import { scenePngFile, sceneSvgFile } from "../scene-image";
import { EditorMessage, ImageFormat } from "./editor-messages";

export const CanvasRegion = Html.ref("CanvasRegion", "div");
export const RenameField = Html.ref("RenameField", "textarea");

export const CopyText = Command.make(
	"CopyText",
	{ args: { done: Schema.String, text: Schema.String } },
	({ done, text }) =>
		Effect.tryPromise(() => navigator.clipboard.writeText(text)).pipe(
			Effect.match({
				onFailure: () => EditorMessage.FailedCopy(),
				onSuccess: () => EditorMessage.SucceededCopy({ text: done }),
			}),
		),
);

export const DownloadFile = Command.make(
	"DownloadFile",
	{ args: { name: Schema.String, text: Schema.String } },
	({ name, text }) =>
		HtmlFiles.download(new File([text], name, { type: "application/vnd.excalidraw+json" })).pipe(
			Effect.as(Component.noop),
		),
);

export const DownloadImage = Command.make(
	"DownloadImage",
	{ args: { format: ImageFormat, name: Schema.String, scene: DrawingScene } },
	({ format, name, scene }) =>
		(format === "svg"
			? sceneSvgFile(scene)
			: scenePngFile(scene, { backgroundColor: backgroundOf(scene), padding: 20, scale: 2 })
		).pipe(
			Effect.flatMap((image) =>
				HtmlFiles.download(new File([image], `${name}.${format}`, { type: image.type })),
			),
			Effect.match({
				onFailure: () => EditorMessage.FailedImage(),
				onSuccess: () => Component.noop,
			}),
			// @effect-diagnostics-next-line strictEffectProvide:off -- The editor runs inside pages that provide no HTTP client.
			Effect.provide(FetchHttpClient.layer),
		),
);

export const ReadDrawingFile = Command.make(
	"ReadDrawingFile",
	{ args: { file: Schema.File }, mode: "switch" },
	({ file }) =>
		HtmlFiles.readAsText(file).pipe(
			Effect.match({
				onFailure: () => EditorMessage.FailedFile({ name: file.name }),
				onSuccess: (text) => EditorMessage.ReadFile({ name: file.name, text }),
			}),
		),
);

export const ExpireNotice = Command.make(
	"ExpireNotice",
	{ args: { id: Schema.Finite, isProblem: Schema.Boolean }, mode: "switch" },
	({ id, isProblem }) =>
		Effect.sleep(isProblem ? "10 seconds" : "5 seconds").pipe(
			Effect.as(EditorMessage.ExpiredNotice({ id })),
		),
);
