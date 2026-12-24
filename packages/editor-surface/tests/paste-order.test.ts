// @vitest-environment jsdom
import { expect, it } from "@effect/vitest";
import { pharmaBatchDispositionFlowchart } from "@sketchi/diagrams/families/flowchart/fixtures";
import { parseCanonicalDiagram, renderDiagram } from "@sketchi/diagrams/family-registry";
import { convertSceneToExcalidraw } from "@sketchi/drawing/excalidraw";
import { Effect, Result } from "effect";
import { BrowserHost } from "effect/ui/html";
import { vi } from "vitest";

import type { EditorEvents } from "../src/editor/editor-model";
import { SceneEditor } from "../src/editor/scene-editor";
import { boxOf, elementById } from "../src/scene/scene-elements";

it.effect("moves the pasted shape, not the copied one, when an arrow key follows at once", () =>
	Effect.gen(function* () {
		vi.stubGlobal(
			"ResizeObserver",
			class {
				observe() {}
				disconnect() {}
			},
		);
		const { appState, elements, files } = parseCanonicalDiagram(
			pharmaBatchDispositionFlowchart,
		).pipe(Result.flatMap(renderDiagram), Result.map(convertSceneToExcalidraw), Result.getOrThrow);
		const scene = { appState, elements, files };
		const page = document.body.appendChild(document.createElement("div"));
		let last: Extract<EditorEvents, { readonly _tag: "Changed" }> | undefined;
		yield* BrowserHost.mountEffect(
			SceneEditor,
			{
				canvasId: "canvas",
				followsScene: false,
				isAnimated: false,
				isDark: false,
				isPlain: true,
				isReadOnly: false,
				keys: "focused",
				openingCamera: null,
				openingNotice: null,
				opensFiles: "in-place",
				resetLabel: null,
				scene,
				title: "Batch disposition",
			},
			page,
			{
				head: false,
				onEmit: (event) => {
					if (event._tag === "Changed") last = event;
				},
			},
		);
		const canvas = document.getElementById("canvas")!;
		canvas.focus();
		// Browsers run microtasks, but not queued tasks, between two key presses.
		const send = (event: Event) =>
			Effect.promise(() => Promise.resolve(canvas.dispatchEvent(event)));
		const press = (key: string) =>
			send(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key }));
		let copied = "";
		const clipboardData = {
			files: [],
			getData: () => copied,
			setData: (_type: string, text: string) => {
				copied = text;
			},
		};
		const use = (type: "copy" | "paste") =>
			send(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { clipboardData }));

		yield* press("Tab");
		const [original] = last!.selection as [string];
		yield* use("copy");
		yield* use("paste");
		yield* press("ArrowRight");

		const [pasted] = last!.selection as [string];
		const was = boxOf(elementById(scene, original)!);
		expect(pasted).not.toBe(original);
		expect(boxOf(elementById(last!.scene, original)!)).toEqual(was);
		expect(boxOf(elementById(last!.scene, pasted)!)).toMatchObject({
			x: was.x + 29,
			y: was.y + 24,
		});
	}),
);
