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
const studio = vi.hoisted(() => ({ openedRevisions: [] as (string | null)[], save: vi.fn() }));

const drafts = vi.hoisted(() => ({
	clear: vi.fn(async () => undefined),
	revision: "",
	write: vi.fn(),
}));
vi.mock("../drawing-drafts", async () => {
	const { Atom } = await import("effect/reactivity");
	const { Effect, Stream } = await import("effect");
	return {
		deleteDrawingDraft: () => Effect.promise(async () => drafts.clear()),
		discardedDrawingDraft: Atom.fn(() => Stream.empty),
		drawingDraft: Atom.family(() =>
			Atom.fn(({ drawing, revision }: { drawing: unknown; revision: string }) =>
				Stream.fromEffect(
					Effect.promise(async () => {
						drafts.revision = revision;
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

function moved(id: string, x: number): ExcalidrawScene {
	return {
		...saved,
		elements: saved.elements.map((element) => (element.id === id ? { ...element, x } : element)),
	};
}

function renderEditor(draft?: ExcalidrawScene, older?: ExcalidrawScene) {
	render(
		<RegistryProvider defaultIdleTTL={1} timeoutResolution={1}>
			<DiagramEditor
				diagramId="dia_test"
				draft={draft}
				drawingRevision={makeStudioRecordId("rev_test")}
				headerLinks={null}
				olderDraft={older && { key: "diagram:dia_test@rev_older", scene: older }}
				scene={saved}
				title="Test diagram"
			/>
		</RegistryProvider>,
	);
}

const saveButton = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
	studio.openedRevisions.length = 0;
	studio.save.mockResolvedValue({});
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string | URL, init: RequestInit) => {
			const payload: unknown = await new Response(init.body).json();
			studio.openedRevisions.push(
				new URL(url, "http://studio.test").searchParams.get("openedRevision"),
			);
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
		const box = moved("box", 20).elements[0]!;
		act(() =>
			canvas.change?.({
				appState: { ...saved.appState, gridSize: 20, scrollX: 40, zoom: { value: 2 } },
				elements: [box],
			}),
		);

		fireEvent.click(saveButton("Save"));
		await waitFor(() => expect(saveButton("Saved")).toHaveProperty("disabled", true));

		expect(studio.save).toHaveBeenCalledWith("dia_test", {
			appState: { gridSize: 20, viewBackgroundColor: "#fffdf8" },
			elements: [box],
			files: {},
		});
		expect(drafts.clear).toHaveBeenCalledOnce();
	});

	it("keeps an edit made while saving as unsaved", async () => {
		let finish: (value: unknown) => void = () => undefined;
		studio.save.mockReturnValue(new Promise((resolve) => (finish = resolve)));
		renderEditor();
		act(() => canvas.change?.(saved));
		act(() => canvas.change?.(moved("box", 20)));
		fireEvent.click(saveButton("Save"));
		expect(saveButton("Saving")).toHaveProperty("disabled", true);

		act(() => canvas.change?.(moved("box", 30)));
		await act(async () => finish({}));

		expect(saveButton("Save")).toHaveProperty("disabled", false);
		// The newer edit moves to the draft for the saved revision.
		await waitFor(() =>
			expect(drafts.write).toHaveBeenLastCalledWith(drawingFromScene(moved("box", 30))),
		);
	});

	it("shows an edit made while the saved draft is being dropped as unsaved", async () => {
		let dropped: () => void = () => undefined;
		drafts.clear.mockReturnValueOnce(
			new Promise<undefined>((resolve) => (dropped = () => resolve(undefined))),
		);
		renderEditor();
		act(() => canvas.change?.(saved));
		act(() => canvas.change?.(moved("box", 20)));
		fireEvent.click(saveButton("Save"));
		await waitFor(() => expect(drafts.clear).toHaveBeenCalledOnce());

		const newer = moved("box", 30);
		act(() => canvas.change?.(newer));
		await act(async () => dropped());

		expect(drafts.write).toHaveBeenLastCalledWith(drawingFromScene(newer));
		expect(saveButton("Save")).toHaveProperty("disabled", false);
	});

	it("names the revision it just saved in the next draft and the next save", async () => {
		renderEditor();
		act(() => canvas.change?.(saved));
		act(() => canvas.change?.(moved("box", 20)));
		fireEvent.click(saveButton("Save"));
		await waitFor(() => expect(saveButton("Saved")).toHaveProperty("disabled", true));
		await new Promise((resolve) => setTimeout(resolve, 20));

		act(() => canvas.change?.(moved("box", 30)));
		await waitFor(() => expect(drafts.revision).toBe("rev_saved"));
		fireEvent.click(saveButton("Save"));
		await waitFor(() => expect(studio.openedRevisions).toEqual(["rev_test", "rev_saved"]));
	});

	it("counts undoing back to the saved drawing as saved, and looking around as no edit", async () => {
		renderEditor();
		act(() => canvas.change?.(saved));
		act(() => canvas.change?.({ ...saved, appState: { ...saved.appState, scrollX: 90 } }));
		expect(drafts.write).not.toHaveBeenCalled();
		expect(saveButton("Saved")).toHaveProperty("disabled", true);

		act(() => canvas.change?.(moved("box", 20)));
		await waitFor(() => expect(drafts.write).toHaveBeenCalledOnce());
		act(() => canvas.change?.({ ...saved, elements: structuredClone(saved.elements) }));

		await waitFor(() => expect(drafts.clear).toHaveBeenCalledOnce());
		expect(saveButton("Saved")).toHaveProperty("disabled", true);
	});

	it("writes a restored older draft under the current revision", async () => {
		const older = moved("box", 70);
		renderEditor(undefined, older);
		act(() => canvas.change?.(saved));
		fireEvent.click(saveButton("Restore"));

		await waitFor(() => expect(drafts.write).toHaveBeenLastCalledWith(drawingFromScene(older)));
		expect(canvas.initial).toBe(older);
		expect(saveButton("Save")).toHaveProperty("disabled", false);
	});

	it("opens a restored draft as unsaved and keeps it when Save fails", async () => {
		const draft = moved("box", 50);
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
