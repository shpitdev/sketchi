import type { ExcalidrawScene } from "@sketchi/drawing/excalidraw";
import type { PngExportOptions } from "@sketchi/editor-surface/scene-image";
import type { IconImagingJob, IconImagingResult } from "@sketchi/icon-draw";
import { Effect, Schema } from "effect";
import { Command, Component } from "effect/ui";
import { Html } from "effect/ui/html";

declare global {
	var sketchiExportPng:
		| ((scene: ExcalidrawScene, options: PngExportOptions) => Promise<string>)
		| undefined;
	var sketchiExportReady: boolean | undefined;
	var sketchiIconJob: ((job: IconImagingJob) => Promise<IconImagingResult>) | undefined;
}

const InstallExports = Command.make("InstallExports", {}, () =>
	Effect.promise(() =>
		Promise.all([import("@sketchi/editor-surface/scene-image"), import("../icons/icon-job")]),
	).pipe(
		Effect.map(([{ scenePngBase64 }, { runIconImagingJob }]) => {
			globalThis.sketchiExportPng = scenePngBase64;
			globalThis.sketchiIconJob = (job) => runIconImagingJob(job, scenePngBase64);
			globalThis.sketchiExportReady = true;
			return Component.noop;
		}),
	),
);

/** Browser Rendering opens this page and calls what it leaves on the window to draw images. */
export const ExportHarnessPage = Html.component({
	name: "ExportHarnessPage",
	model: Schema.Null,
	message: Schema.Never,
}).make({
	init: ($) => $.set(null).run(InstallExports.make()),
	update: ($) => $.model,
	view: (h) => h.main.attrs({ "aria-hidden": "true", hidden: "" }),
});
