import { type CanvasSpec } from "@sketchi/drawing";
import { formatContractSchemaError } from "@sketchi/diagrams/build/request-issues";
import { ExcalidrawFile } from "@sketchi/drawing/excalidraw";
import { Context, Effect, Layer } from "effect";

import { decodeOr } from "../document";
import { HeadlessPngRenderError } from "./diagnostics";
import {
	adaptivePngExportScale,
	renderFilesDiagnostic,
	renderLimitDiagnostic,
	type RenderLimitDiagnostic,
	TITLE_HEIGHT,
} from "./limits";

export interface PngRenderInput {
	readonly scene?: CanvasSpec;
	readonly excalidraw: ExcalidrawFile;
}

export class CliPngRenderer extends Context.Service<
	CliPngRenderer,
	{
		readonly renderPng: (
			input: PngRenderInput,
		) => Effect.Effect<Uint8Array, HeadlessPngRenderError>;
		/** The share artifact as Excalidraw restores it, kept as built so it is stored byte for byte. */
		readonly normalizeExcalidraw: (
			input: unknown,
		) => Effect.Effect<unknown, HeadlessPngRenderError>;
	}
>()("@sketchi/cli/CliPngRenderer") {}

const EXCALIFONT_UNICODE_RANGES = [
	"U+20-7e,U+a0-a3,U+a5-a6,U+a8-ab,U+ad-b1,U+b4,U+b6-b8,U+ba-ff,U+131,U+152-153,U+2bc,U+2c6,U+2da,U+2dc,U+304,U+308,U+2013-2014,U+2018-201a,U+201c-201e,U+2020,U+2022,U+2024-2026,U+2030,U+2039-203a,U+20ac,U+2122,U+2212",
	"U+100-130,U+132-137,U+139-149,U+14c-151,U+154-17e,U+192,U+1fc-1ff,U+218-21b,U+237,U+1e80-1e85,U+1ef2-1ef3,U+2113",
	"U+400-45f,U+490-491,U+2116",
	"U+37e,U+384-38a,U+38c,U+38e-393,U+395-3a1,U+3a3-3a8,U+3aa-3cf,U+3d7",
	"U+2c7,U+2d8-2d9,U+2db,U+2dd,U+302,U+306-307,U+30a-30c,U+326-328,U+212e,U+2211,U+fb01-fb02",
	"U+462-463,U+472-475,U+4d8-4d9,U+4e2-4e3,U+4e6-4e9,U+4ee-4ef",
	"U+300-301,U+303",
].flatMap((descriptor) =>
	descriptor.split(",").map((range) => {
		const [start = "", explicitEnd] = range.slice(2).split("-");
		const end = explicitEnd ?? start;
		return [Number.parseInt(start, 16), Number.parseInt(end, 16)] as const;
	}),
);

function unsupportedGlyph(text: string): string | undefined {
	for (const glyph of text) {
		const codePoint = glyph.codePointAt(0);
		if (
			codePoint !== undefined &&
			codePoint !== 0x09 &&
			codePoint !== 0x0a &&
			codePoint !== 0x0d &&
			!EXCALIFONT_UNICODE_RANGES.some(([start, end]) => codePoint >= start && codePoint <= end)
		) {
			return `U+${codePoint.toString(16).toUpperCase().padStart(4, "0")}`;
		}
	}
	return undefined;
}

/** Charts, Gantt charts and Sankey diagrams draw their own title in the scene; a second banner would repeat it. */
function bannerTitle(scene: PngRenderInput["scene"]): string | undefined {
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

function limitExceeded(failure: RenderLimitDiagnostic): HeadlessPngRenderError {
	return HeadlessPngRenderError.make({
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

function rasterizationFailed(cause: unknown): HeadlessPngRenderError {
	return HeadlessPngRenderError.make({
		cause,
		code: "rasterization_failed",
		stage: "rasterization",
		message: "Unable to rasterize the stored diagram as PNG.",
		details: [],
	});
}

/**
 * Size and glyph checks that need neither Excalidraw nor the rasterizer. They run on stored
 * data, so anything they throw (an oversized point list, say) is a rasterization failure.
 */
function renderableFailure(
	excalidraw: ExcalidrawFile,
	title: string | undefined,
): HeadlessPngRenderError | undefined {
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
		const unsupported = unsupportedGlyph(text);
		if (unsupported) {
			return HeadlessPngRenderError.make({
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

const renderPng = Effect.fn("sketchi.cli.render.png")(function* (input: PngRenderInput) {
	const { title, failure } = yield* Effect.try({
		try: () => {
			const title = bannerTitle(input.scene);
			return { title, failure: renderableFailure(input.excalidraw, title) };
		},
		catch: rasterizationFailed,
	});
	if (failure) return yield* failure;
	const runtime = yield* Effect.tryPromise({
		try: () => import("./png-renderer-runtime"),
		catch: rasterizationFailed,
	});
	const svg = yield* Effect.tryPromise({
		try: () => runtime.renderSvg(input, title),
		catch: rasterizationFailed,
	});
	const scale = adaptivePngExportScale(svg.width, svg.height);
	if (typeof scale !== "number") return yield* limitExceeded(scale);
	return yield* Effect.try({
		try: () => runtime.rasterize(svg, scale),
		catch: rasterizationFailed,
	});
});

function restoreFailed(cause: unknown): HeadlessPngRenderError {
	return HeadlessPngRenderError.make({
		cause,
		code: "invalid_render_artifact",
		stage: "artifact",
		message: "Unable to restore the Excalidraw share artifact.",
		details: [],
	});
}

/** Decode a restored share artifact as a render input. */
export const decodeRenderInput = decodeOr(ExcalidrawFile, (error) =>
	HeadlessPngRenderError.make({
		cause: new Error("Stored Excalidraw data failed schema validation."),
		code: "invalid_render_artifact",
		stage: "artifact",
		message: "Stored Excalidraw data failed schema validation.",
		details: formatContractSchemaError(error)
			.issues.slice(0, 8)
			.map((issue) => issue.message),
	}),
);

const normalizeExcalidraw = Effect.fn("sketchi.cli.render.normalize")(function* (input: unknown) {
	const runtime = yield* Effect.tryPromise({
		try: () => import("./png-renderer-runtime"),
		catch: restoreFailed,
	});
	return yield* Effect.tryPromise({
		try: () => runtime.normalizeExcalidrawArtifact(input),
		catch: restoreFailed,
	});
});

export const CliPngRendererLive = Layer.succeed(CliPngRenderer, {
	renderPng,
	normalizeExcalidraw,
});

export { HeadlessPngRenderError } from "./diagnostics";
