import type { ExcalidrawScene } from "@sketchi/drawing/excalidraw";
import { Record } from "effect";
import { Component } from "effect/ui";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { it } from "vitest";

import { DrawingCanvasEvents } from "@/components/drawing-canvas";
import { LoadedCanvas } from "@/components/lazy-drawing-canvas";
import { makeStudioRecordId, type StudioRecordId } from "../contracts";
import { drawingFromScene, type EditableDrawing } from "../diagram-drawing";
import { DiagramEditor, DiagramEditorMessage, KeepDrafts, SaveDrawing } from "../diagram-editor";
import { draftKey } from "../drawing-drafts";

const diagramId = makeStudioRecordId("dia_test");
const opened = makeStudioRecordId("rev_opened");
const next = makeStudioRecordId("rev_next");
const olderDraft = draftKey(diagramId, "rev_older");
const openedDraft = draftKey(diagramId, opened);
const nextDraft = draftKey(diagramId, next);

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
	const edit = (drawing: ExcalidrawScene, draft = openedDraft) =>
		draw(drawing)
			.expectExact(keeps({ [draft]: drawing }))
			.resolve(KeepDrafts, Component.noop);
	// The canvas reports what it opened.
	draw(kept.draft ?? saved).expectNone();
	return { draw, edit, editor, expectSaveButton };
}

const keeps = (drafts: Readonly<Record<string, ExcalidrawScene | null>>) =>
	KeepDrafts.make({
		drafts: Record.map(drafts, (drawing) => drawing && drawingFromScene(drawing)),
	});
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
	})
		.expectExact(KeepDrafts.make({ drafts: { [openedDraft]: drawing } }))
		.resolve(KeepDrafts, Component.noop)
		.click("Save");
	expectSaveButton("Saving", "disabled");
	editor
		.expectExact(SaveDrawing.make({ diagramId, drawing, openedRevision: opened }))
		.resolve(SaveDrawing, succeeded)
		.expectExact(keeps({ [openedDraft]: null }));
	expectSaveButton("Saved", "disabled");
});

it("keeps an edit made while saving as unsaved, in the draft of the saved revision", () => {
	const { draw, edit, expectSaveButton } = openEditor();
	edit(withBoxAt(20)).click("Save").keepPending(SaveDrawing);
	draw(withBoxAt(30))
		.expectExact(saves(opened, withBoxAt(20)), keeps({ [openedDraft]: withBoxAt(30) }))
		.resolve(KeepDrafts, Component.noop)
		.resolve(SaveDrawing, succeeded)
		.expectExact(keeps({ [openedDraft]: null, [nextDraft]: withBoxAt(30) }));
	expectSaveButton("Save", "enabled");
});

it("names the revision it just saved in the next draft and the next save", () => {
	const { edit, editor, expectSaveButton } = openEditor();
	edit(withBoxAt(20))
		.click("Save")
		.resolve(SaveDrawing, succeeded)
		.resolve(KeepDrafts, Component.noop);
	edit(withBoxAt(30), nextDraft);
	expectSaveButton("Save", "enabled");
	editor.click("Save").expectExact(saves(next, withBoxAt(30)));
});

it("counts undoing back to the saved drawing as saved, and looking around as no edit", () => {
	const { draw, edit, expectSaveButton } = openEditor();
	draw({ ...saved, appState: { ...saved.appState, scrollX: 90 } }).expectNone();
	expectSaveButton("Saved", "disabled");
	edit(withBoxAt(20));
	draw({ ...saved, elements: structuredClone(saved.elements) }).expectExact(
		keeps({ [openedDraft]: null }),
	);
	expectSaveButton("Saved", "disabled");
});

it("writes a restored older draft under the current revision", () => {
	const older = withBoxAt(70);
	const { editor, expectSaveButton } = openEditor({
		olderDraft: { drawing: older, key: olderDraft },
	});
	editor
		.click("Restore")
		.expectExact(keeps({ [olderDraft]: null, [openedDraft]: older }))
		.resolve(KeepDrafts, Component.noop);
	expectSaveButton("Save", "enabled");
	editor.click("Save").expectExact(saves(opened, older));
});

it("stores the changes on a conflict, since only the tab they were opened from may have stored them", () => {
	const { edit, expectSaveButton } = openEditor();
	edit(withBoxAt(20))
		.click("Save")
		.resolve(SaveDrawing, DiagramEditorMessage.FoundConflict())
		.expectExact(keeps({ [openedDraft]: withBoxAt(20) }));
	expectSaveButton("Not saved", "disabled");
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
