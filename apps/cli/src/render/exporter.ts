import { CanvasSpec } from "@sketchi/drawing";
import { ExcalidrawFile } from "@sketchi/drawing/excalidraw";
import { Context, Effect, Layer, type Schema } from "effect";

import type { DiagramFormat, RenderedFormat } from "../contracts";
import { decodeOr, parseJsonText } from "../document";
import { CliExportError, CliFilesystemError, CliStorageError } from "../errors";
import { CliImageRenderer, type ImageRenderError } from "./image-renderer";
import { DiagramStore } from "../store/service";

export class DiagramExporter extends Context.Service<
	DiagramExporter,
	{
		readonly exportArtifact: (
			diagramId: string,
			format: DiagramFormat,
		) => Effect.Effect<Uint8Array, CliExportError | CliFilesystemError | CliStorageError>;
	}
>()("@sketchi/cli/DiagramExporter") {}

function renderFailed(diagramId: string, format: RenderedFormat, error?: ImageRenderError) {
	const recoveryCommand = `sketchi export ${diagramId} --format ${format} --dest ${diagramId}.${format}`;
	return CliExportError.make({
		code: error?.code ?? "invalid_render_artifact",
		diagramId,
		storagePath: `~/.sketchi/diagrams/${diagramId}`,
		recoveryCommand,
		message: error?.message ?? "Unable to read the stored artifacts the image renders from.",
		hint: `The canonical record is preserved. Retry with: ${recoveryCommand}`,
		details: error ? [`stage:${error.stage}`, ...error.details] : ["stage:artifact"],
	});
}

function decodeStored<S extends Schema.Decoder<unknown>>(
	diagramId: string,
	format: RenderedFormat,
	schema: S,
	bytes: Uint8Array,
) {
	const failed = () => renderFailed(diagramId, format);
	return parseJsonText(new TextDecoder().decode(bytes), failed).pipe(
		Effect.flatMap(decodeOr(schema, failed)),
	);
}

export const DiagramExporterLive = Layer.effect(
	DiagramExporter,
	Effect.gen(function* () {
		const store = yield* DiagramStore;
		const renderer = yield* CliImageRenderer;

		const renderStored = Effect.fn("sketchi.cli.export.render")(function* (
			diagramId: string,
			format: RenderedFormat,
			artifacts: {
				readonly scene?: Uint8Array;
				readonly excalidraw: Uint8Array;
			},
		) {
			const excalidraw = yield* decodeStored(
				diagramId,
				format,
				ExcalidrawFile,
				artifacts.excalidraw,
			);
			const scene = artifacts.scene
				? yield* decodeStored(diagramId, format, CanvasSpec, artifacts.scene)
				: undefined;
			const drawing = { excalidraw, ...(scene ? { scene } : {}) };
			return yield* (
				format === "png" ? renderer.renderPng(drawing) : renderer.renderSvg(drawing)
			).pipe(Effect.mapError((error) => renderFailed(diagramId, format, error)));
		});

		const exportArtifact = Effect.fn("sketchi.cli.export.artifact")(function* (
			diagramId: string,
			format: DiagramFormat,
		) {
			const source = yield* store.readExportSource(diagramId, format);
			return source._tag === "StoredArtifact"
				? source.bytes
				: yield* renderStored(diagramId, source.format, source);
		});

		return { exportArtifact };
	}),
);
