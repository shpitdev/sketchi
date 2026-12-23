import type { CanvasSpec } from "@sketchi/drawing";
import type { ExcalidrawFile } from "@sketchi/drawing/excalidraw";
import { glyphOutsideExcalifont } from "@sketchi/drawing/svg";
import { Context, Effect, Layer } from "effect";

import { ImageRenderError } from "./diagnostics";
import {
	adaptivePngExportScale,
	renderFilesDiagnostic,
	renderLimitDiagnostic,
	type RenderLimitDiagnostic,
	TITLE_HEIGHT,
} from "./limits";

export interface StoredDrawing {
	readonly scene?: CanvasSpec;
	readonly excalidraw: ExcalidrawFile;
}

export class CliImageRenderer extends Context.Service<
	CliImageRenderer,
	{
		readonly renderPng: (drawing: StoredDrawing) => Effect.Effect<Uint8Array, ImageRenderError>;
		readonly renderSvg: (drawing: StoredDrawing) => Effect.Effect<Uint8Array, ImageRenderError>;
	}
>()("@sketchi/cli/CliImageRenderer") {}

function bannerTitle(scene: StoredDrawing["scene"]): string | undefined {
	if (
		!scene ||
		scene.elements.some(
			(element) =>
				element.id === "chart:title" ||
				element.id === "gantt:title" ||
				element.id === "text:journey:title" ||
				element.id === "sankey:title" ||
				element.id === "quadrant:title",
		)
	)
		return undefined;
	return scene.title;
}

function limitExceeded(failure: RenderLimitDiagnostic): ImageRenderError {
	return ImageRenderError.make({
		cause: new Error(failure.message),
		code: "render_limit_exceeded",
		stage: "geometry",
		message: "The diagram exceeds a safe PNG rendering limit.",
		details: [
			`limit:${failure.code}`,
			failure.message,
			...(failure.observed === undefined
				? []
				: [`observed:${String(Math.ceil(failure.observed))}`]),
			...(failure.limit === undefined ? [] : [`limit_value:${String(failure.limit)}`]),
		],
	});
}

function rasterizationFailed(cause: unknown): ImageRenderError {
	return ImageRenderError.make({
		cause,
		code: "rasterization_failed",
		stage: "rasterization",
		message: "Unable to rasterize the stored diagram as PNG.",
		details: [],
	});
}

function renderableFailure(
	excalidraw: ExcalidrawFile,
	title: string | undefined,
): ImageRenderError | undefined {
	const sizeFailure =
		renderLimitDiagnostic(excalidraw.elements, title !== undefined ? TITLE_HEIGHT : 0) ??
		renderFilesDiagnostic(excalidraw.files, excalidraw.elements);
	if (sizeFailure) return limitExceeded(sizeFailure);
	const textValues = [
		...(title !== undefined ? [title] : []),
		...excalidraw.elements.flatMap((element) =>
			"text" in element && typeof element["text"] === "string" ? [element["text"]] : [],
		),
		...excalidraw.elements.flatMap((element) =>
			element["type"] === "frame" && typeof element["name"] === "string" ? [element["name"]] : [],
		),
	];
	for (const text of textValues) {
		const glyph = glyphOutsideExcalifont(text);
		if (glyph !== undefined) {
			const unsupported = `U+${(glyph.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`;
			return ImageRenderError.make({
				cause: new Error(`The bundled Excalifont does not support glyph ${unsupported}.`),
				code: "unsupported_render_glyph",
				stage: "font",
				message: "The bundled Excalifont cannot render every diagram glyph.",
				details: [`glyph:${unsupported}`],
			});
		}
	}
	return undefined;
}

const loadDrawingImages = Effect.tryPromise({
	try: () => import("./drawing-images"),
	catch: rasterizationFailed,
});

const renderPng = Effect.fn("sketchi.cli.render.png")(function* (drawing: StoredDrawing) {
	const { title, failure } = yield* Effect.try({
		try: () => {
			const title = bannerTitle(drawing.scene);
			return { title, failure: renderableFailure(drawing.excalidraw, title) };
		},
		catch: rasterizationFailed,
	});
	if (failure) return yield* failure;
	const { drawingToRasterize, rasterizedPng } = yield* loadDrawingImages;
	const svg = yield* Effect.try({
		try: () => drawingToRasterize(drawing, title),
		catch: rasterizationFailed,
	});
	const scale = adaptivePngExportScale(svg.width, svg.height);
	if (typeof scale !== "number") return yield* limitExceeded(scale);
	return yield* Effect.tryPromise({
		try: () => rasterizedPng(svg.markup(scale)),
		catch: rasterizationFailed,
	});
});

const renderSvg = Effect.fn("sketchi.cli.render.svg")(function* (drawing: StoredDrawing) {
	const { svgFile } = yield* loadDrawingImages;
	return yield* Effect.try({
		try: () => svgFile(drawing, bannerTitle(drawing.scene)),
		catch: (cause) =>
			ImageRenderError.make({
				cause,
				code: "invalid_render_artifact",
				stage: "artifact",
				message: "Unable to draw the stored diagram as SVG.",
				details: [],
			}),
	});
});

export const CliImageRendererLive = Layer.succeed(CliImageRenderer, { renderPng, renderSvg });

export { ImageRenderError } from "./diagnostics";
