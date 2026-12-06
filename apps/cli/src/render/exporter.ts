import { CanvasSpec } from "@sketchi/drawing";
import { ExcalidrawFile } from "@sketchi/drawing/excalidraw";
import { Context, Effect, Layer, type Schema } from "effect";

import type { DiagramFormat } from "../contracts";
import { decodeOr, parseJsonText } from "../document";
import { CliExportError, CliFilesystemError, CliStorageError } from "../errors";
import { CliPngRenderer, type HeadlessPngRenderError } from "./png-renderer";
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

function renderFailed(diagramId: string, error?: HeadlessPngRenderError) {
	const recoveryCommand = `sketchi export ${diagramId} --format png --dest ${diagramId}.png`;
	return CliExportError.make({
		code: error?.code ?? "invalid_render_artifact",
		diagramId,
		storagePath: `~/.sketchi/diagrams/${diagramId}`,
		recoveryCommand,
		message: error?.message ?? "Unable to read the stored artifacts the PNG renders from.",
		hint: `The canonical record is preserved. Retry with: ${recoveryCommand}`,
		details: error ? [`stage:${error.stage}`, ...error.details] : ["stage:artifact"],
	});
}

/** Decode one stored JSON artifact; anything unreadable is a render failure of the record. */
function decodeStored<S extends Schema.Decoder<unknown>>(
	diagramId: string,
	schema: S,
	bytes: Uint8Array,
) {
	const failed = () => renderFailed(diagramId);
	return parseJsonText(new TextDecoder().decode(bytes), failed).pipe(
		Effect.flatMap(decodeOr(schema, failed)),
	);
}

export const DiagramExporterLive = Layer.effect(
	DiagramExporter,
	Effect.gen(function* () {
		const store = yield* DiagramStore;
		const renderer = yield* CliPngRenderer;

		const renderStoredPng = Effect.fn("sketchi.cli.export.renderPng")(function* (
			diagramId: string,
			artifacts: {
				readonly scene?: Uint8Array;
				readonly excalidraw: Uint8Array;
			},
		) {
			const excalidraw = yield* decodeStored(diagramId, ExcalidrawFile, artifacts.excalidraw);
			const scene = artifacts.scene
				? yield* decodeStored(diagramId, CanvasSpec, artifacts.scene)
				: undefined;
			return yield* renderer
				.renderPng({ excalidraw, ...(scene ? { scene } : {}) })
				.pipe(Effect.mapError((error) => renderFailed(diagramId, error)));
		});

		const exportArtifact = Effect.fn("sketchi.cli.export.artifact")(function* (
			diagramId: string,
			format: DiagramFormat,
		) {
			const source = yield* store.readExportSource(diagramId, format);
			return source._tag === "StoredArtifact"
				? source.bytes
				: yield* renderStoredPng(diagramId, source);
		});

		return { exportArtifact };
	}),
);
