import "@tanstack/react-start/server-only";

import { CanvasSpec } from "@sketchi/drawing";
import { convertSceneToExcalidraw, ExcalidrawElement } from "@sketchi/drawing/excalidraw";
import {
	ArtifactStorage,
	type ArtifactStorageError,
	BuildRuntimeEnvironment,
	editFlowchart,
	flowchartEditsFromExcalidraw,
	StoredFlowchartDocumentSchema,
} from "@sketchi/diagrams/flowchart";
import { Context, Effect, Layer, Option, Schema } from "effect";

import type { StudioDrawing } from "./contracts";
import { StudioSourceArtifactError, type StudioProjectsError } from "./errors.server";

export interface StudioFlowchartCanvasEditsShape {
	/**
	 * Returns the artifact whose flowchart document matches the saved canvas. That is
	 * `artifactId` itself unless the canvas holds flowchart edits and every live element
	 * belongs to the flowchart.
	 */
	readonly applyCanvasEdits: (input: {
		readonly artifactId: string;
		readonly canvas: StudioDrawing;
		/** The last saved drawing, the canvas the editor opened when one exists. */
		readonly openedDrawing: Effect.Effect<StudioDrawing | undefined, StudioProjectsError>;
	}) => Effect.Effect<string, StudioProjectsError>;
}

export class StudioFlowchartCanvasEdits extends Context.Service<
	StudioFlowchartCanvasEdits,
	StudioFlowchartCanvasEditsShape
>()("@sketchi/studio/projects/StudioFlowchartCanvasEdits") {}

const decodeElements = Schema.decodeUnknownEffect(Schema.Array(ExcalidrawElement));

export const StudioFlowchartCanvasEditsLive = Layer.effect(
	StudioFlowchartCanvasEdits,
	Effect.gen(function* () {
		const build = yield* Effect.context<ArtifactStorage | BuildRuntimeEnvironment>();
		const storage = Context.get(build, ArtifactStorage);
		const storageFailed = (artifactId: string) => (error: ArtifactStorageError) =>
			StudioSourceArtifactError.make({
				artifactId,
				cause: error,
				code: "storage_failed",
				message: `Flowchart artifact "${artifactId}" could not be read.`,
				status: 500,
			});

		const readFormat = (artifactId: string, format: "document" | "scene") =>
			storage.read(artifactId, format).pipe(
				Effect.mapError(storageFailed(artifactId)),
				Effect.map((stored) => stored?.data),
			);

		// With no saved drawing, the editor opened the artifact's own scene.
		const generatedCanvas = Effect.fn("studioPersistence.flowchartCanvas.generated")(function* (
			artifactId: string,
		) {
			const scene = Schema.decodeUnknownOption(CanvasSpec)(yield* readFormat(artifactId, "scene"));
			return Option.isSome(scene) ? convertSceneToExcalidraw(scene.value).elements : undefined;
		});

		const applyCanvasEdits = Effect.fn("studioPersistence.flowchartCanvas.apply")(function* ({
			artifactId,
			canvas,
			openedDrawing,
		}: Parameters<StudioFlowchartCanvasEditsShape["applyCanvasEdits"]>[0]) {
			const document = Schema.decodeUnknownOption(StoredFlowchartDocumentSchema)(
				yield* readFormat(artifactId, "document"),
			);
			if (Option.isNone(document)) return artifactId;
			const opened = (yield* openedDrawing)?.elements ?? (yield* generatedCanvas(artifactId));
			if (!opened) return artifactId;
			const { edits, unrecognizedElements } = flowchartEditsFromExcalidraw(
				document.value.spec,
				yield* decodeElements(canvas.elements).pipe(Effect.orDie),
				yield* decodeElements(opened).pipe(Effect.orDie),
			);
			// The drawing keeps anything the document cannot hold, so the document is
			// left alone rather than made canonical for only part of the canvas.
			if (edits.length === 0 || unrecognizedElements.length > 0) return artifactId;
			const edited = yield* editFlowchart({
				artifactId,
				edits,
				options: { inlineArtifacts: [] },
			}).pipe(Effect.provideContext(build));
			if (edited.ok) return edited.artifact.artifactId;
			if (edited.status === "storage_failed")
				return yield* StudioSourceArtifactError.make({
					artifactId,
					code: "storage_failed",
					message: `Flowchart artifact "${artifactId}" could not be edited.`,
					status: 500,
				});
			yield* Effect.logWarning("Studio canvas edits left the flowchart document unchanged", {
				artifactId,
				status: edited.status,
			});
			return artifactId;
		});

		return StudioFlowchartCanvasEdits.of({ applyCanvasEdits });
	}),
);
