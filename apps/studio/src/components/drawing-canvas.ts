import { ExcalidrawScene } from "@sketchi/drawing/excalidraw";
import {
	openedScene,
	problemsText,
	registerDrawingFonts,
	reportedScene,
	SceneEditor,
} from "@sketchi/editor-surface/scene-editor";
import { Effect, Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";

const DrawingCanvasMessage = UiSchema.TaggedEnum({
	ChangedDrawing: { drawing: ExcalidrawScene },
	ChangedMotion: { isReduced: Schema.Boolean },
});

export const DrawingCanvasEvents = UiSchema.TaggedEnum({
	/** The drawing, what is selected in it or the view of it. */
	Changed: { drawing: ExcalidrawScene },
});

const RegisterFonts = Command.make("RegisterFonts", {}, () =>
	Effect.as(Effect.sync(registerDrawingFonts), Component.noop),
);

// The editor tells a new drawing from the one it shows by identity.
const openedDrawings = new WeakMap<ExcalidrawScene, ReturnType<typeof openedScene>>();

function opened(drawing: ExcalidrawScene) {
	const known = openedDrawings.get(drawing) ?? openedScene(drawing);
	openedDrawings.set(drawing, known);
	return known;
}

/** The hand-drawn editor, or its view of a drawing when it is read only. */
export const DrawingCanvas = Html.component({
	name: "DrawingCanvas",
	props: Schema.Struct({
		/** Read as the canvas opens; edits live in the canvas from then on, unless it follows. */
		drawing: ExcalidrawScene,
		/** Shows each later drawing in the place of the one before. */
		followsDrawing: Schema.optionalKey(Schema.Boolean),
		isReadOnly: Schema.Boolean,
		title: Schema.String,
	}),
	model: Schema.Struct({ prefersStillness: Schema.NullOr(Schema.Boolean) }),
	message: DrawingCanvasMessage,
	events: DrawingCanvasEvents,
}).make({
	init: ($) => $.set({ prefersStillness: null }).run(RegisterFonts.make()),
	update: {
		ChangedDrawing: ($, { drawing }) => $.emit(DrawingCanvasEvents.Changed({ drawing })),
		ChangedMotion: (_, { isReduced }) => ({ prefersStillness: isReduced }),
	},
	subscriptions: () => [
		HtmlSubscription.onMediaQuery("(prefers-reduced-motion: reduce)", (isReduced) =>
			DrawingCanvasMessage.ChangedMotion({ isReduced }),
		),
	],
	view: (h, { prefersStillness }) => {
		const { drawing, followsDrawing = false, isReadOnly, title } = h.props;
		const { problems, scene } = opened(drawing);
		return h.section
			.class("sketchi-excalidraw-scene-canvas")
			.attrs({ "aria-label": title, "data-view-mode": `${isReadOnly}` })
			.children(
				h.div.class("sketchi-excalidraw-scene-canvas__host").children(
					prefersStillness !== null &&
						SceneEditor(h, {
							props: {
								canvasId: "drawing-canvas",
								followsScene: followsDrawing,
								isAnimated: !prefersStillness,
								isDark: false,
								isPlain: isReadOnly,
								isReadOnly,
								keys: "focused",
								openingCamera: null,
								openingNotice: isReadOnly ? null : (problemsText(problems) ?? null),
								opensFiles: "in-place",
								resetLabel: null,
								scene,
								title,
							},
							onEmit: {
								Changed: (change) =>
									DrawingCanvasMessage.ChangedDrawing({ drawing: reportedScene(change) }),
								// A file opened "in-place" is a change like any other.
								OpenedDrawing: () => undefined,
							},
							fallback: () =>
								h.p
									.class("sketchi-excalidraw-scene-canvas__loading")
									.attr("role", "alert")
									.children("Canvas unavailable"),
						}),
				),
				!followsDrawing &&
					h.div.class("sketchi-excalidraw-scene-canvas__loading").children("Loading canvas"),
			);
	},
});
