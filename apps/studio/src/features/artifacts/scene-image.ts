import type { ExcalidrawScene } from "@sketchi/drawing/excalidraw";
import { fontFaceRule, fontFilesFor, sceneSvg } from "@sketchi/drawing/svg";
import { Effect, Schema } from "effect";
import { Base64 } from "effect/encoding";
import { FetchHttpClient, HttpClient } from "effect/http";

export interface PngExportOptions {
	readonly backgroundColor: string;
	readonly padding: number;
	readonly scale: number;
}

/** Chrome canvas ceilings: per-side length and total pixels. */
const MAX_CANVAS_SIDE = 16_384;
const MAX_CANVAS_PIXELS = 64_000_000;
const PNG_DATA_URL = "data:image/png;base64,";

class CanvasFailure extends Schema.TaggedError<CanvasFailure, { readonly brand: unique symbol }>()(
	"CanvasFailure",
	{ message: Schema.String, cause: Schema.optionalKey(Schema.Unknown) },
) {}

const embeddedFonts = Effect.fnUntraced(function* ({ elements }: ExcalidrawScene) {
	const client = HttpClient.filterStatusOk(yield* HttpClient.HttpClient);
	const rules = yield* Effect.forEach(
		fontFilesFor(elements),
		(font) =>
			client.get(new URL(`/fonts/${font.file}`, window.location.origin)).pipe(
				Effect.flatMap((response) => response.arrayBuffer),
				Effect.map((bytes) => fontFaceRule(font, Base64.encode(new Uint8Array(bytes)))),
			),
		{ concurrency: "unbounded" },
	);
	return rules.join("");
});

const svgBlob = (markup: string) => new Blob([markup], { type: "image/svg+xml" });

/** An SVG file that carries its own fonts, so it looks the same wherever it opens. */
export const sceneSvgFile = Effect.fn("Studio.scene.svgFile")(function* (scene: ExcalidrawScene) {
	const fontCss = yield* embeddedFonts(scene);
	return svgBlob(sceneSvg(scene, { fontCss }).markup());
});

const loadedSvg = Effect.fnUntraced(function* (markup: string) {
	const url = yield* Effect.acquireRelease(
		Effect.sync(() => URL.createObjectURL(svgBlob(markup))),
		(created) => Effect.sync(() => URL.revokeObjectURL(created)),
	);
	const image = new Image();
	image.src = url;
	yield* Effect.tryPromise({
		try: () => image.decode(),
		catch: (cause) => new CanvasFailure({ message: "The drawing could not be loaded.", cause }),
	});
	return image;
});

const scenePng = Effect.fn("Studio.scene.png")(function* (
	scene: ExcalidrawScene,
	{ backgroundColor, padding, scale: requestedScale }: PngExportOptions,
) {
	const fontCss = yield* embeddedFonts(scene);
	const { height, markup, width } = sceneSvg(scene, { backgroundColor, fontCss, padding });
	const scale = Math.min(
		requestedScale,
		MAX_CANVAS_SIDE / Math.max(width, height, 1),
		Math.sqrt(MAX_CANVAS_PIXELS / Math.max(width * height, 1)),
	);
	const canvas = document.createElement("canvas");
	canvas.width = Math.floor(width * scale);
	canvas.height = Math.floor(height * scale);
	const context = canvas.getContext("2d");
	if (!context) return yield* new CanvasFailure({ message: "Canvas 2D is unavailable." });
	context.drawImage(yield* loadedSvg(markup(scale)), 0, 0);
	return canvas.toDataURL("image/png").slice(PNG_DATA_URL.length);
}, Effect.scoped);

export const scenePngBase64 = (scene: ExcalidrawScene, options: PngExportOptions) =>
	// @effect-diagnostics-next-line strictEffectProvide:off -- The export harness calls this from a browser page, outside any runtime.
	Effect.runPromise(scenePng(scene, options).pipe(Effect.provide(FetchHttpClient.layer)));
