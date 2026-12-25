import { expect, it } from "@effect/vitest";
import { classFixture } from "@sketchi/diagrams/families/class/document/sample-class-diagram";
import { erFixture } from "@sketchi/diagrams/families/er/sample-er";
import { pharmaBatchDispositionFlowchart } from "@sketchi/diagrams/families/flowchart/fixtures";
import { vennFixture } from "@sketchi/diagrams/families/venn/sample-venn";
import { wireframeFixture } from "@sketchi/diagrams/families/wireframe/document/sample-wireframe";
import {
	type CanonicalDiagram,
	parseCanonicalDiagram,
	renderDiagram,
} from "@sketchi/diagrams/family-registry";
import { convertSceneToExcalidraw } from "@sketchi/drawing/excalidraw";
import { Effect, Layer, Result, Schema } from "effect";
import { Component, Route, Router, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { HtmlPlay, HtmlScene } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";

import { AttachCanvas } from "../src/editor/attach-canvas";
import { CanvasRegion, RenameField } from "../src/editor/editor-commands";
import { EditorMessage } from "../src/editor/editor-messages";
import type { EditorProps } from "../src/editor/editor-model";
import { SceneEditor } from "../src/editor/scene-editor";
import { groupOf, reachable } from "../src/scene/hit-test";
import { boxOf, type DrawingScene, elementById, labelOf } from "../src/scene/scene-elements";

const surface = Locator.attr("class", /sketchi-editor-surface/u);

const drawn = (diagram: CanonicalDiagram): DrawingScene =>
	parseCanonicalDiagram(diagram).pipe(
		Result.flatMap(renderDiagram),
		Result.map(convertSceneToExcalidraw),
		Result.map(({ appState, elements, files }) => ({ appState, elements, files })),
		Result.getOrThrow,
	);

const scene = drawn(pharmaBatchDispositionFlowchart);

const props: EditorProps = {
	canvasId: "canvas",
	followsScene: false,
	isAnimated: false,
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

const plain = (key: string, shift = false, ctrl = false) => ({ ...CTRL_Z, ctrl, key, shift });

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

/** Presses a key on the canvas and gives what the page is told, or undefined when nothing changed. */
function press(editor: OpenEditor, key: string, shift = false, ctrl = false) {
	editor.fire(surface, "keydown", plain(key, shift, ctrl));
	const change = reported(editor);
	if (key === "Delete" || (ctrl && key === "d")) refocused(editor);
	return change?._tag === "Changed" ? change : undefined;
}

const refocused = (editor: OpenEditor) =>
	editor.resolve(
		HtmlCommand.focus(CanvasRegion, () => Component.noop, { preventScroll: true }),
		{ found: true },
	);

const placesOf = (drawing: DrawingScene, ids: readonly string[]) =>
	ids.map((id) => {
		const { x, y } = boxOf(elementById(drawing, id)!);
		return { x, y };
	});

const erScene = drawn(erFixture);
const customers = groupOf(erScene, "node:customers").toSorted();

it.effect.each([classFixture, erFixture, wireframeFixture, vennFixture])(
	"steps through whole groups with Tab, moves and deletes them whole, then lets focus leave",
	(diagram) =>
		Effect.gen(function* () {
			const opening = drawn(diagram);
			const editor = yield* opened({ scene: opening });
			reported(editor);
			const seen = new Set<string>();
			const [first] = press(editor, "Tab")!.selection as [string];
			press(editor, "Escape");
			for (let stop = press(editor, "Tab"); stop; stop = press(editor, "Tab")) {
				const { selection } = stop;
				expect(selection.toSorted()).toEqual(groupOf(opening, selection[0]!).toSorted());
				for (const id of selection) seen.add(id);
				if (selection.length === 1) continue;
				expect(placesOf(press(editor, "ArrowRight", true)!.scene, selection)).toEqual(
					placesOf(opening, selection).map(({ x, y }) => ({ x: x + 25, y })),
				);
				press(editor, "z", false, true);
			}
			editor.expectIgnored();
			expect(seen).toEqual(new Set(reachable(opening).map(({ id }) => id)));

			press(editor, "a", false, true);
			expect(press(editor, "Tab")?.selection).toEqual(groupOf(opening, first).toReversed());
			press(editor, "a", false, true);
			let group = press(editor, "Tab", true)!.selection;
			while (group.length === 1) group = press(editor, "Tab", true)!.selection;
			const { scene: left } = press(editor, "Delete")!;
			expect(group.filter((id) => elementById(left, id))).toEqual([]);
		}),
);

it.effect("goes inside a group to edit one text, and Escape selects the whole group again", () =>
	Effect.gen(function* () {
		const editor = yield* opened({ scene: erScene });
		reported(editor);
		press(editor, "Tab");
		expect(press(editor, "Enter")?.selection).toEqual(["node:customers:header"]);
		expect(press(editor, "Tab")?.selection).toEqual(["text:customers:keys"]);
		expect(press(editor, "Tab", true)?.selection).toEqual(["node:customers:header"]);
		press(editor, "Enter");
		editor.resolve(
			HtmlCommand.select(RenameField, () => Component.noop),
			{ found: true },
		);
		const field = Locator.attr("aria-label", "Label");
		editor.fire(field, "input", { value: "clients" });
		const renamed = reported(editor);
		editor.fire(field, "keydown", { ...plain("Enter"), editable: true });
		reported(editor);
		refocused(editor);
		expect(
			renamed?._tag === "Changed" && labelOf(renamed.scene, "node:customers:header"),
		).toMatchObject({ originalText: "clients" });
		expect(press(editor, "Escape")?.selection.toSorted()).toEqual(customers);
		expect(press(editor, "Escape")?.selection).toEqual([]);
	}),
);

it.effect("leaves locked elements alone and keeps a copied group together", () =>
	Effect.gen(function* () {
		const isLocked = (id: string) => id === "text:customers:keys" || /:orders(?::|$)/u.test(id);
		const locked: DrawingScene = {
			...erScene,
			elements: erScene.elements.map((element) =>
				isLocked(element.id) ? { ...element, locked: true } : element,
			),
		};
		const editor = yield* opened({ scene: locked });
		reported(editor);
		const { selection } = press(editor, "Tab")!;
		expect(selection.toSorted()).toEqual(customers.filter((id) => !isLocked(id)));
		const { scene: nudged } = press(editor, "ArrowDown")!;
		expect(elementById(nudged, "text:customers:keys")).toBe(
			elementById(locked, "text:customers:keys"),
		);
		expect(press(editor, "Tab")?.selection).toContain("node:order_items");
		press(editor, "Tab", true);

		const copy = press(editor, "d", false, true)!.selection;
		expect(copy).toHaveLength(selection.length);
		press(editor, "Tab", true);
		expect(press(editor, "Tab")?.selection.toSorted()).toEqual(copy.toSorted());
		const { scene: left } = press(editor, "Delete")!;
		expect(left.elements.map(({ id }) => id)).toEqual(locked.elements.map(({ id }) => id));
	}),
);

it.effect("takes a whole table when a sweep misses its edge or a click narrows Select all", () =>
	Effect.gen(function* () {
		const editor = yield* opened({ scene: erScene });
		const shown = reported(editor);
		if (shown?._tag !== "Changed") throw new Error("The editor did not report its view");
		const { camera } = shown;
		const table = boxOf(elementById(erScene, "node:customers")!);
		const selectedBy = (
			...steps: (readonly [
				event: "pointerdown" | "pointermove" | "pointerup",
				x: number,
				y: number,
			])[]
		) => {
			let change = reported(editor);
			for (const [event, x, y] of steps) {
				editor.fire(surface, event, {
					button: 0,
					pointerId: 1,
					pointerType: "mouse",
					shift: false,
					x: (x - camera.x) * camera.zoom,
					y: (y - camera.y) * camera.zoom,
				});
				change = reported(editor) ?? change;
			}
			return change?._tag === "Changed" ? change.selection.toSorted() : undefined;
		};
		const [right, inside] = [table.x + table.width + 10, table.y + table.height - 4];
		expect(
			selectedBy(
				["pointerdown", table.x - 10, table.y - 10],
				["pointermove", right, inside],
				["pointerup", right, inside],
			),
		).toEqual(customers);

		press(editor, "a", false, true);
		expect(
			selectedBy(
				["pointerdown", table.x + 8, table.y + 8],
				["pointerup", table.x + 8, table.y + 8],
			),
		).toEqual(customers);
	}),
);

it.effect("moves a group out of its frame as one", () =>
	Effect.gen(function* () {
		const editor = yield* opened({ scene: drawn(wireframeFixture) });
		reported(editor);
		while (!press(editor, "Tab")!.selection.includes("wf:login:3:box"));
		const framesAfterNudge = () => {
			const { scene: nudged, selection } = press(editor, "ArrowRight", true)!;
			return selection.map((id) => elementById(nudged, id)!["frameId"]);
		};
		for (let nudges = 0; nudges < 7; nudges += 1)
			expect(framesAfterNudge()).toEqual(["frame:login", "frame:login", "frame:login"]);
		expect(framesAfterNudge()).toEqual([null, null, null]);
	}),
);

const Address = Route.union({
	Drawing: Route.make("/drawing"),
	Elsewhere: Route.make("/elsewhere"),
});
const PageMessage = UiSchema.TaggedEnum({ ChangedAddress: { route: Address } });

it.effect("opens the newer saved drawing on Back, not the canvas the reader left", () => {
	let saved = scene;
	const Page = Html.component({
		name: "Page",
		props: Schema.Struct({ route: Address }),
		model: Schema.Struct({ route: Address }),
		message: PageMessage,
	}).make({
		init: ($) => ({ route: $.props.route }),
		update: { ChangedAddress: ($, { route }) => $.set({ route }) },
		subscriptions: ({ model }) => [
			Router.subscription(Address, model.route, (route) => PageMessage.ChangedAddress({ route })),
		],
		view: (h, { route }) =>
			h.main(
				route._tag === "Drawing" &&
					SceneEditor(h, { key: "drawing", props: { ...props, keys: "none", scene: saved } }),
			),
	});
	return Effect.gen(function* () {
		const page = yield* HtmlPlay.make(Page, Router.props(Address));
		const router = yield* Router.Router;
		const measured = page.mounted(
			AttachCanvas,
			EditorMessage.MeasuredCanvas({ viewport: { x: 0, y: 0, width: 1200, height: 800 } }),
		);
		yield* measured;
		expect(page.root.text()).toContain("Reject batch");
		yield* Effect.andThen(router.navigate("/elsewhere"), TestHost.settle);
		expect(page.root.text()).toBe("");
		saved = drawn(classFixture);
		yield* Effect.andThen(router.back, TestHost.settle);
		yield* measured;
		expect(page.root.text()).toContain("Drawable");
		expect(page.root.text()).not.toContain("Reject batch");
	}).pipe(
		Effect.provide(
			Router.memory({ routes: Address, url: "/drawing" }).pipe(
				Layer.provideMerge(TestHost.layer()),
			),
		),
	);
});
