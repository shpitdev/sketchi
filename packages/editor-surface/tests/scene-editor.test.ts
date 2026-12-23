import { expect, it } from "@effect/vitest";
import { pharmaBatchDispositionFlowchart } from "@sketchi/diagrams/families/flowchart/fixtures";
import { parseCanonicalDiagram, renderDiagram } from "@sketchi/diagrams/family-registry";
import { convertSceneToExcalidraw } from "@sketchi/drawing/excalidraw";
import { Effect, Result } from "effect";
import { Component } from "effect/ui";
import { HtmlCommand } from "effect/ui/html";
import { HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";

import { AttachCanvas } from "../src/editor/attach-canvas";
import { CanvasRegion, RenameField } from "../src/editor/editor-commands";
import { EditorMessage } from "../src/editor/editor-messages";
import type { EditorProps } from "../src/editor/editor-model";
import { SceneEditor } from "../src/editor/scene-editor";
import { type DrawingScene, labelOf } from "../src/scene/scene-elements";

const surface = Locator.attr("class", /sketchi-editor-surface/u);

const scene: DrawingScene = parseCanonicalDiagram(pharmaBatchDispositionFlowchart).pipe(
	Result.flatMap(renderDiagram),
	Result.map(convertSceneToExcalidraw),
	Result.map(({ appState, elements, files }) => ({ appState, elements, files })),
	Result.getOrThrow,
);

const props: EditorProps = {
	isDark: false,
	isPlain: false,
	isReadOnly: false,
	keys: "focused",
	openingCamera: null,
	openingNotice: null,
	opensFiles: "in-place",
	resetLabel: null,
	scene,
	title: "Batch disposition",
};

const CTRL_Z = {
	alt: false,
	composing: false,
	ctrl: true,
	editable: false,
	key: "z",
	meta: false,
	repeat: false,
	shift: false,
};

const boundId = (binding: unknown) =>
	typeof binding === "object" && binding !== null ? Reflect.get(binding, "elementId") : undefined;

const opened = (overrides: Partial<EditorProps> = {}) =>
	HtmlScene.make(SceneEditor, { ...props, ...overrides }).pipe(
		Effect.map((editor) =>
			editor.mounted(
				AttachCanvas,
				EditorMessage.MeasuredCanvas({ viewport: { x: 0, y: 0, width: 1200, height: 800 } }),
			),
		),
	);

type OpenEditor = Effect.Success<ReturnType<typeof opened>>;

/** The change the page around the editor was told about, if any. */
function reported(editor: OpenEditor) {
	const [first, ...rest] = editor.current.emitted;
	if (first) editor.emitted(first, ...rest);
	return [first, ...rest].at(-1);
}

function drag(editor: OpenEditor, at: ReturnType<typeof dragOf>) {
	editor.fire(surface, "pointerdown", at(0, 0));
	reported(editor);
	editor.fire(surface, "pointermove", at(-60, -40));
	reported(editor);
	editor.fire(surface, "pointerup", at(-60, -40));
	return reported(editor);
}

function dragOf(
	shape: { readonly x: number; readonly y: number; readonly width: number },
	camera: string,
) {
	const [zoom, left, top] = camera.match(/-?[\d.]+/gu)!.map(Number) as [number, number, number];
	return (dx: number, dy: number) => ({
		button: 0,
		pointerId: 1,
		pointerType: "mouse",
		shift: false,
		x: (shape.x + shape.width / 2 + left) * zoom + dx,
		y: (shape.y + 6 + top) * zoom + dy,
	});
}

const arrow = scene.elements.find((element) => element.type === "arrow")!;
const shape = scene.elements.find(
	({ id }) => id === boundId(arrow["startBinding"]),
)! as unknown as {
	readonly id: string;
	readonly width: number;
	readonly x: number;
	readonly y: number;
};
const label = labelOf(scene, shape.id)!;

it.effect("drags a shape with its label, then undoes it from the canvas with the keyboard", () =>
	Effect.gen(function* () {
		const editor = yield* opened();
		const places = () =>
			[shape.id, label.id].map(
				(id) => editor.get(Locator.attr("data-element", id)).attrs?.["transform"],
			);
		const at = dragOf(
			shape,
			`${editor.get(Locator.attr("transform", /^scale/u)).attrs?.["transform"]}`,
		);

		reported(editor);
		const before = places();
		expect(drag(editor, at)).toMatchObject({ isEdited: true });
		for (const [index, place] of places().entries()) expect(place).not.toBe(before[index]);

		editor.fire(surface, "keydown", CTRL_Z);
		expect(places()).toEqual(before);
		expect(reported(editor)).toMatchObject({ isEdited: false, scene });
	}),
);

it.effect("changes nothing in a read-only drawing", () =>
	Effect.gen(function* () {
		const editor = yield* opened({ isReadOnly: true });
		const place = () => editor.get(Locator.attr("data-element", shape.id)).attrs?.["transform"];
		const at = dragOf(
			shape,
			`${editor.get(Locator.attr("transform", /^scale/u)).attrs?.["transform"]}`,
		);
		reported(editor);
		const before = place();
		expect(drag(editor, at)).not.toMatchObject({ isEdited: true });
		expect(place()).toBe(before);
	}),
);

it.effect("reports words still in the label field, and takes them back on Escape", () =>
	Effect.gen(function* () {
		const editor = yield* opened();
		const field = Locator.attr("aria-label", "Label");
		const at = dragOf(
			shape,
			`${editor.get(Locator.attr("transform", /^scale/u)).attrs?.["transform"]}`,
		);
		reported(editor);
		drag(editor, at);
		editor.fire(surface, "keydown", { ...CTRL_Z, ctrl: false, key: "Enter" });
		reported(editor);
		editor.resolve(
			HtmlCommand.select(RenameField, () => Component.noop),
			{ found: true },
		);

		editor.fire(field, "input", { value: "Typed, not yet kept" });
		const typed = reported(editor);
		expect(typed?._tag === "Changed" && labelOf(typed.scene, shape.id)).toMatchObject({
			originalText: "Typed, not yet kept",
		});

		editor.fire(field, "keydown", { ...CTRL_Z, ctrl: false, editable: true, key: "Escape" });
		const cancelled = reported(editor);
		editor.resolve(
			HtmlCommand.focus(CanvasRegion, () => Component.noop, { preventScroll: true }),
			{ found: true },
		);
		expect(cancelled?._tag === "Changed" && labelOf(cancelled.scene, shape.id)).toMatchObject({
			originalText: label["originalText"],
		});
	}),
);
