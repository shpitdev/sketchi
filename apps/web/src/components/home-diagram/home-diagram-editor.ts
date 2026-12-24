import "@sketchi/editor-surface/canvas.css";
import {
	openedScene,
	registerDrawingFonts,
	SceneEditor,
} from "@sketchi/editor-surface/scene-editor";
import { Effect, Fiber, Layer } from "effect";
import { BrowserHost } from "effect/ui/html";

import { HOME_DIAGRAM } from "./home-diagram-data";

export type StoredScene = Parameters<typeof openedScene>[0];

/**
 * Opens a fresh editor exactly where the picture drew the diagram, so nothing jumps as it takes the
 * picture's place. Returns what closes it.
 */
export function openHomeDiagramEditor(paper: HTMLElement, stored: StoredScene): () => void {
	registerDrawingFonts();
	const prefersStillness = matchMedia("(prefers-reduced-motion: reduce)").matches;
	const container = document.createElement("section");
	container.className = "home-diagram__editor";
	container.setAttribute("aria-label", HOME_DIAGRAM.title);
	paper.append(container);
	const editor = Effect.runFork(
		Layer.launch(
			BrowserHost.mount(
				SceneEditor,
				{
					canvasId: "home-diagram-canvas",
					followsScene: false,
					isAnimated: !prefersStillness,
					isDark: false,
					isPlain: false,
					isReadOnly: false,
					keys: "focused",
					openingCamera: prefersStillness
						? null
						: { ...HOME_DIAGRAM.origin, zoom: paper.clientWidth / HOME_DIAGRAM.width },
					openingNotice: null,
					opensFiles: "in-place",
					resetLabel: null,
					scene: openedScene(stored).scene,
					title: HOME_DIAGRAM.title,
				},
				container,
				{
					fallback: (_failure, h) =>
						h.p
							.class("home-diagram__stopped")
							.attr("role", "alert")
							.children("The editor stopped working. Reset it to start again."),
					head: false,
				},
			),
		),
	);
	return () => {
		Effect.runFork(Fiber.interrupt(editor));
		container.remove();
	};
}
