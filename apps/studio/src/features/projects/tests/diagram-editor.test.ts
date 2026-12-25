import type { ExcalidrawScene } from "@sketchi/drawing/excalidraw";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { it } from "vitest";

import { DrawingCanvasEvents } from "@/components/drawing-canvas";
import { LoadedCanvas } from "@/components/lazy-drawing-canvas";
import { makeStudioRecordId, type StudioRecordId } from "../contracts";
import { drawingFromScene, type EditableDrawing } from "../diagram-drawing";
import { DiagramEditor, DiagramEditorMessage, KeepDraft, SaveDrawing } from "../diagram-editor";
import { draftKey } from "../drawing-drafts";

const diagramId = makeStudioRecordId("dia_test");
const opened = makeStudioRecordId("rev_opened");
const next = makeStudioRecordId("rev_next");
const olderKey = "diagram:dia_test@rev_older";

const saved: ExcalidrawScene = {
	appState: { viewBackgroundColor: "#fffdf8" },
	elements: [
		{ id: "box", type: "rectangle", version: 1, x: 0 },
		{ id: "label", type: "text", version: 1, x: 0 },
	],
};

const withBoxAt = (x: number): ExcalidrawScene => ({
	...saved,
	elements: saved.elements.map((element) => (element.id === "box" ? { ...element, x } : element)),
});

function openEditor(kept: Partial<typeof EditableDrawing.Type> = {}) {
	const editor = HtmlScene.start(DiagramEditor, {
		diagramId,
		draft: null,
		drawing: saved,
		drawingRevision: opened,
		olderDraft: null,
		projectId: makeStudioRecordId("proj_test"),
		title: "Test diagram",
		...kept,
	});
	const draw = (drawing: ExcalidrawScene) =>
		editor.childEmit(LoadedCanvas, diagramId, DrawingCanvasEvents.Changed({ drawing }));
	const expectSaveButton = (name: string, state: "disabled" | "enabled") =>
		editor
			.expect(HtmlLocator.role("button", { name: new RegExp(`^${name}$`, "u") }))
			.toBeDisabled(state === "disabled");
	// The canvas reports what it opened.
	draw(kept.draft ?? saved).expectNone();
	return { draw, editor, expectSaveButton };
}

const writes = (revision: StudioRecordId, drawing: ExcalidrawScene) =>
	KeepDraft.make({ drawing: drawingFromScene(drawing), key: draftKey(diagramId, revision) });
const drops = (key: string) => KeepDraft.make({ drawing: null, key });
const saves = (openedRevision: StudioRecordId, drawing: ExcalidrawScene) =>
	SaveDrawing.make({ diagramId, drawing: drawingFromScene(drawing), openedRevision });
const succeeded = DiagramEditorMessage.SucceededSave({ revision: next });

it("saves the current drawing, then drops the draft it covered", () => {
	const { draw, editor, expectSaveButton } = openEditor();
	const [box] = withBoxAt(20).elements;
	const drawing = {
		appState: { gridSize: 20, viewBackgroundColor: "#fffdf8" },
		elements: [box!],
		files: {},
	};
	draw({
		appState: { ...drawing.appState, scrollX: 40, zoom: { value: 2 } },
		elements: drawing.elements,
	}).click("Save");
	expectSaveButton("Saving", "disabled");
	editor
		.expectExact(
			KeepDraft.make({ drawing, key: draftKey(diagramId, opened) }),
			SaveDrawing.make({ diagramId, drawing, openedRevision: opened }),
		)
		.resolve(SaveDrawing, succeeded)
		.expectExact(drops(draftKey(diagramId, opened)));
	expectSaveButton("Saved", "disabled");
});

it("keeps an edit made while saving as unsaved, in the draft of the saved revision", () => {
	const { draw, expectSaveButton } = openEditor();
	draw(withBoxAt(20)).click("Save").keepPending(SaveDrawing);
	draw(withBoxAt(30))
		.expectExact(saves(opened, withBoxAt(20)), writes(opened, withBoxAt(30)))
		.resolve(SaveDrawing, succeeded)
		.expectExact(writes(next, withBoxAt(30)), drops(draftKey(diagramId, opened)));
	expectSaveButton("Save", "enabled");
});

it("names the revision it just saved in the next draft and the next save", () => {
	const { draw, editor, expectSaveButton } = openEditor();
	draw(withBoxAt(20)).click("Save").resolve(SaveDrawing, succeeded);
	draw(withBoxAt(30)).expectExact(drops(draftKey(diagramId, opened)), writes(next, withBoxAt(30)));
	expectSaveButton("Save", "enabled");
	editor.click("Save").expectHas(saves(next, withBoxAt(30)));
});

it("counts undoing back to the saved drawing as saved, and looking around as no edit", () => {
	const { draw, expectSaveButton } = openEditor();
	draw({ ...saved, appState: { ...saved.appState, scrollX: 90 } }).expectNone();
	expectSaveButton("Saved", "disabled");
	draw(withBoxAt(20)).expectExact(writes(opened, withBoxAt(20)));
	draw({ ...saved, elements: structuredClone(saved.elements) }).expectExact(
		drops(draftKey(diagramId, opened)),
	);
	expectSaveButton("Saved", "disabled");
});

it("writes a restored older draft under the current revision", () => {
	const older = withBoxAt(70);
	const { editor, expectSaveButton } = openEditor({
		olderDraft: { drawing: older, key: olderKey },
	});
	editor.click("Restore").expectExact(writes(opened, older), drops(olderKey));
	expectSaveButton("Save", "enabled");
	editor.click("Save").expectHas(saves(opened, older));
});

it("opens a restored draft as unsaved and keeps it when Save fails", () => {
	const draft = withBoxAt(50);
	const { editor, expectSaveButton } = openEditor({ draft });
	expectSaveButton("Save", "enabled");
	editor
		.click("Save")
		.expectExact(saves(opened, draft))
		.resolve(SaveDrawing, DiagramEditorMessage.FailedSave({ refusal: null }))
		.expectNone();
	expectSaveButton("Save failed, retry", "enabled");
});
