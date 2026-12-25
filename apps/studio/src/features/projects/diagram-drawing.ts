import {
	ExcalidrawScene,
	type ExcalidrawElement,
	storedAppState,
} from "@sketchi/drawing/excalidraw";
import { Array, Effect, Equal, Record, Schema } from "effect";
import { HttpApiClient } from "effect/http-api";
import { Query } from "effect/ui";

import { loadArtifact } from "../artifacts/artifact-review";
import { orRequestError, readOnceWhileOpen, StudioApi, StudioRequestError } from "./api-clients";
import { StudioRecordIdSchema, type StudioDrawing } from "./contracts";
import { keepDrafts, readDrawingDrafts } from "./drawing-drafts";
import { StudioHttpApi } from "./http-api";

const decodeDrawing = HttpApiClient.decodeResponse(StudioHttpApi, {
	group: "projects",
	endpoint: "drawing",
});

const DiagramDrawing = Schema.Struct({
	diagramId: StudioRecordIdSchema,
	drawing: ExcalidrawScene,
	/** The saved drawing that `drawing` is. Every save makes another. */
	drawingRevision: StudioRecordIdSchema,
	projectId: StudioRecordIdSchema,
	title: Schema.String,
});

const loadDiagramDrawing = Effect.fn("Studio.diagram.drawing")(function* (diagramId: string) {
	const id = yield* Schema.decodeEffect(StudioRecordIdSchema)(diagramId);
	const api = yield* StudioApi;
	const { diagram, project } = yield* api.projects.diagram({ params: { diagramId: id } });
	const stored = yield* api.projects.drawing({
		params: { diagramId: id },
		responseMode: "response-only",
	});
	// A saved drawing is authoritative, including drawings written before metadata
	// publication changed. Only an actual 404 falls back to the generated artifact.
	const drawing =
		stored.status === 404
			? (yield* loadArtifact(diagram.artifactId)).drawing
			: sceneFromDrawing((yield* decodeDrawing(stored)).drawing);
	const { drawingRevision, title } = diagram;
	return { diagramId: id, drawing, drawingRevision, projectId: project.id, title };
}, orRequestError("Studio diagram could not be loaded."));

export class SavedDiagram extends Query.Service<SavedDiagram>()("studio/SavedDiagram", {
	...readOnceWhileOpen,
	args: { diagramId: Schema.String },
	success: DiagramDrawing,
	error: StudioRequestError,
}) {
	static readonly layer = this.toLayer(({ diagramId }) => loadDiagramDrawing(diagramId));
}

export const EditableDrawing = Schema.Struct({
	...DiagramDrawing.fields,
	/** Unsaved changes to `drawing`. */
	draft: Schema.NullOr(ExcalidrawScene),
	/** Unsaved changes made from an older revision, offered but never applied unasked. */
	olderDraft: Schema.NullOr(Schema.Struct({ drawing: ExcalidrawScene, key: Schema.String })),
});

/** A saved diagram, with the changes this browser has kept for it. */
export class EditableDiagram extends Query.Service<EditableDiagram>()("studio/EditableDiagram", {
	...readOnceWhileOpen,
	args: { diagramId: Schema.String },
	success: EditableDrawing,
	error: StudioRequestError,
}) {
	static readonly layer = this.toLayer(({ diagramId }) =>
		Effect.gen(function* () {
			const saved = yield* loadDiagramDrawing(diagramId);
			const { draft, older } = yield* readDrawingDrafts(diagramId, saved.drawingRevision);
			const olderDraft = older && { drawing: sceneFromDrawing(older.drawing), key: older.key };
			// Another tab may have saved the same changes.
			const isOlderSaved = olderDraft && isSameDrawing(olderDraft.drawing, saved.drawing);
			if (isOlderSaved) yield* keepDrafts({ [olderDraft.key]: null });
			return {
				...saved,
				draft: draft ? sceneFromDrawing(draft.drawing) : null,
				olderDraft: olderDraft && !isOlderSaved ? olderDraft : null,
			};
		}),
	);
}

function sceneFromDrawing(drawing: StudioDrawing): ExcalidrawScene {
	return {
		appState: { ...drawing.appState },
		// Stored drawings are validated Excalidraw elements; this is the one cast back.
		elements: drawing.elements as unknown as ExcalidrawScene["elements"],
		files: drawing.files,
	};
}

export function drawingFromScene(scene: ExcalidrawScene): StudioDrawing {
	const elements = Array.filter(scene.elements, (element) => !element.isDeleted);
	const fileIds = new Set(
		Array.flatMap(elements, (element) =>
			typeof element.fileId === "string" ? [element.fileId] : [],
		),
	);
	const files = Record.fromEntries(
		Array.filter(Record.toEntries(scene.files ?? {}), ([fileId]) => fileIds.has(fileId)),
	);
	return { appState: storedAppState(scene.appState), elements, files };
}

const contentOf = ({ updated, version, versionNonce, ...content }: ExcalidrawElement) => content;

const isSameElement = (left: ExcalidrawElement, right: ExcalidrawElement) =>
	left === right || Equal.equals(contentOf(left), contentOf(right));

/** Compares what would be saved, so undoing an edit counts as no change and moving the view never does. */
export function isSameDrawing(left: ExcalidrawScene, right: ExcalidrawScene): boolean {
	if (left === right) return true;
	const [before, after] = [drawingFromScene(left), drawingFromScene(right)];
	return (
		Array.makeEquivalence(isSameElement)(
			before.elements as unknown as readonly ExcalidrawElement[],
			after.elements as unknown as readonly ExcalidrawElement[],
		) &&
		Equal.equals(before.appState, after.appState) &&
		Equal.equals(before.files, after.files)
	);
}
