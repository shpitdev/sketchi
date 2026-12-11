import { RegistryProvider } from "@effect/atom-react";
import { type ExcalidrawScene } from "@sketchi/drawing/excalidraw";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const canvas = vi.hoisted(
	(): { change?: (scene: ExcalidrawScene) => void; initial?: ExcalidrawScene } => ({}),
);
vi.mock("@sketchi/editor-surface", () => ({
	DrawingEditor: ({
		onSceneChange,
		scene,
	}: {
		onSceneChange: (scene: ExcalidrawScene) => void;
		scene: ExcalidrawScene;
	}) => {
		canvas.change = onSceneChange;
		canvas.initial = scene;
		return <div>Canvas</div>;
	},
}));
const studio = vi.hoisted(() => ({ save: vi.fn() }));

const drafts = vi.hoisted(() => ({ clear: vi.fn(async () => undefined), write: vi.fn() }));
vi.mock("../drawing-drafts", async () => {
	const { Atom } = await import("effect/reactivity");
	const { Effect, Stream } = await import("effect");
	return {
		deleteDrawingDraft: () => Effect.promise(async () => drafts.clear()),
		discardedDrawingDraft: Atom.fn(() => Stream.empty),
		drawingDraft: Atom.family(() =>
			Atom.fn(({ drawing }: { drawing: unknown }) =>
				Stream.fromEffect(
					Effect.promise(async () => {
						if (drawing === undefined) await drafts.clear();
						else drafts.write(drawing);
					}),
				),
			),
		),
	};
});

import { makeStudioRecordId } from "../contracts";
import { drawingFromScene } from "../diagram-drawing";
import { DiagramEditor } from "../diagram-editor";

const saved: ExcalidrawScene = {
	appState: { viewBackgroundColor: "#fffdf8" },
	elements: [
		{ id: "box", type: "rectangle", version: 1, x: 0 },
		{ id: "label", type: "text", version: 1, x: 0 },
	],
};

function edit(scene: ExcalidrawScene, id: string, version: number): ExcalidrawScene {
	return {
		...scene,
		elements: scene.elements.map((element) =>
			element.id === id ? { ...element, version, x: version * 10 } : element,
		),
	};
}

function renderEditor(draft?: ExcalidrawScene) {
	render(
		<RegistryProvider defaultIdleTTL={1} timeoutResolution={1}>
			<DiagramEditor
				diagramId="dia_test"
				draft={draft}
				drawingRevision={makeStudioRecordId("rev_test")}
				headerLinks={null}
				olderDraft={undefined}
				scene={saved}
				title="Test diagram"
			/>
		</RegistryProvider>,
	);
}

const saveButton = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
	studio.save.mockResolvedValue({});
	vi.stubGlobal(
		"fetch",
		vi.fn(async (_url: unknown, init: RequestInit) => {
			const payload: unknown = await new Response(init.body).json();
			await studio.save("dia_test", payload);
			return Response.json({
				ok: true,
				auth: { status: "anonymous", message: "Anonymous" },
				session: { kind: "anonymous" },
				diagram: {
					id: "dia_test",
					projectId: "proj_test",
					artifactId: "artifact",
					drawingRevision: "rev_saved",
					title: "Saved",
					createdAt: "2026-11-15",
					updatedAt: "2026-11-15",
					source: { kind: "playground-artifact", artifactId: "artifact" },
					editUrl: "/diagrams/dia_test/edit",
					reviewUrl: "/diagrams/dia_test",
				},
			});
		}),
	);
});
afterEach(() => {
	vi.clearAllMocks();
	vi.unstubAllGlobals();
});

describe("Studio diagram editor", () => {
	it("saves the current drawing, then drops the draft it covered", async () => {
		renderEditor();
		act(() => canvas.change?.(saved));
		const moved = edit(saved, "box", 2);
		const removed = {
			...moved,
			elements: moved.elements.map((element) =>
				element.id === "label" ? { ...element, isDeleted: true, version: 2 } : element,
			),
		};
		act(() => canvas.change?.(removed));

		fireEvent.click(saveButton("Save"));
		await waitFor(() => expect(saveButton("Saved")).toHaveProperty("disabled", true));

		expect(studio.save).toHaveBeenCalledWith("dia_test", {
			appState: { viewBackgroundColor: "#fffdf8" },
			elements: [moved.elements[0]],
			files: {},
		});
		expect(drafts.clear).toHaveBeenCalledOnce();
	});

	it("keeps an edit made while saving as unsaved", async () => {
		let finish: (value: unknown) => void = () => undefined;
		studio.save.mockReturnValue(new Promise((resolve) => (finish = resolve)));
		renderEditor();
		act(() => canvas.change?.(saved));
		act(() => canvas.change?.(edit(saved, "box", 2)));
		fireEvent.click(saveButton("Save"));
		expect(saveButton("Saving")).toHaveProperty("disabled", true);

		act(() => canvas.change?.(edit(saved, "box", 3)));
		await act(async () => finish({}));

		expect(saveButton("Save")).toHaveProperty("disabled", false);
		// The newer edit moves to the draft for the saved revision.
		await waitFor(() =>
			expect(drafts.write).toHaveBeenLastCalledWith(drawingFromScene(edit(saved, "box", 3))),
		);
	});

	it("shows an edit made while the saved draft is being dropped as unsaved", async () => {
		let dropped: () => void = () => undefined;
		drafts.clear.mockReturnValueOnce(
			new Promise<undefined>((resolve) => (dropped = () => resolve(undefined))),
		);
		renderEditor();
		act(() => canvas.change?.(saved));
		act(() => canvas.change?.(edit(saved, "box", 2)));
		fireEvent.click(saveButton("Save"));
		await waitFor(() => expect(drafts.clear).toHaveBeenCalledOnce());

		const newer = edit(saved, "box", 3);
		act(() => canvas.change?.(newer));
		await act(async () => dropped());

		expect(drafts.write).toHaveBeenLastCalledWith(drawingFromScene(newer));
		expect(saveButton("Save")).toHaveProperty("disabled", false);
	});

	// Regression: Excalidraw hands every change the same elements, edited in place.
	// Comparing against the previous scene then never saw an edit, so no draft was
	// written and reload lost unsaved work.
	it("writes a draft for edits Excalidraw makes in place", async () => {
		renderEditor();
		const elements = saved.elements.map((element) => ({ ...element }));
		act(() => canvas.change?.({ ...saved, elements }));
		const drafted: unknown[] = [];
		drafts.write.mockImplementationOnce((drawing: unknown) =>
			drafted.push(structuredClone(drawing)),
		);

		Object.assign(elements[0]!, { version: 2, x: 20 });
		act(() => canvas.change?.({ ...saved, elements }));

		await waitFor(() => expect(drafted).toHaveLength(1));
		expect(drafted[0]).toEqual(drawingFromScene(edit(saved, "box", 2)));
		expect(saveButton("Save")).toHaveProperty("disabled", false);
	});

	it("opens a restored draft as unsaved and keeps it when Save fails", async () => {
		const draft = edit(saved, "box", 5);
		studio.save.mockRejectedValue(new Error("offline"));
		renderEditor(draft);
		expect(canvas.initial).toBe(draft);
		act(() => canvas.change?.(draft));
		expect(saveButton("Save")).toHaveProperty("disabled", false);

		fireEvent.keyDown(screen.getByText("Canvas"), { ctrlKey: true, key: "s" });
		await waitFor(() => expect(saveButton("Save failed, retry")).toBeTruthy());

		expect(studio.save).toHaveBeenCalledOnce();
		expect(drafts.clear).not.toHaveBeenCalled();
	});
});
