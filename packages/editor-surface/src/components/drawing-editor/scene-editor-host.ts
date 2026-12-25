import type { ExcalidrawScene } from "@sketchi/drawing/excalidraw";
import { Effect, Fiber } from "effect";
import { BrowserHost } from "effect/ui/html";

import type { Camera, EditorProps } from "../../editor/editor-model";
import { reportedScene } from "../../editor/reported-scene";
import { SceneEditor } from "../../editor/scene-editor";
import { registerDrawingFonts } from "../../lib/drawing-fonts";
import { openedScene, problemsText } from "../../scene/opened-scene";

export interface DrawingEditorOptions {
	/**
	 * Draws `scene` in, then shows each later one in the same place: what stays slides, what is new
	 * is drawn and what is gone fades. For drawings the reader watches rather than edits.
	 */
	followsScene?: boolean;
	/**
	 * The drawing point at the top left corner, and the zoom, to open at before easing to the whole
	 * drawing. Lets the editor take the place of a picture of the drawing without a jump.
	 */
	openingCamera?: { readonly x: number; readonly y: number; readonly zoom: number };
	onSceneChange?: (scene: ExcalidrawScene) => void;
	scene: ExcalidrawScene;
	theme?: "dark" | "light";
	title: string;
	viewModeEnabled?: boolean;
	zenModeEnabled?: boolean;
}

/** What the page around the editor may change while a drawing is open. */
export interface EditorSettings {
	readonly followsScene: boolean;
	readonly isDark: boolean;
	readonly isPlain: boolean;
	readonly isReadOnly: boolean;
	/** The drawing to show. Only an editor that follows its scene reads a later one. */
	readonly stored: ExcalidrawScene;
	readonly title: string;
}

export function editorSettings({
	followsScene = false,
	scene,
	theme = "light",
	title,
	viewModeEnabled = false,
	zenModeEnabled = true,
}: DrawingEditorOptions): EditorSettings {
	return {
		followsScene,
		isDark: theme === "dark",
		isPlain: zenModeEnabled,
		isReadOnly: viewModeEnabled,
		stored: scene,
		title,
	};
}

export interface HostedEditor {
	readonly close: () => void;
	readonly update: (settings: EditorSettings) => void;
}

/** Runs the Effect UI editor in an element it adds to `host` and removes on close. */
export function hostSceneEditor(
	host: HTMLElement,
	key: string,
	openingCamera: Camera | null,
	settings: EditorSettings,
	onSceneChange: (scene: ExcalidrawScene) => void,
): HostedEditor {
	registerDrawingFonts();
	const container = host.ownerDocument.createElement("div");
	container.className = "sketchi-excalidraw-scene-canvas__host";
	host.append(container);
	let opened = { ...openedScene(settings.stored), stored: settings.stored };
	const sceneIn = ({ followsScene, stored }: EditorSettings) => {
		if (followsScene && stored !== opened.stored) opened = { ...openedScene(stored), stored };
		return opened;
	};
	const propsFor = (current: EditorSettings): EditorProps => {
		const { followsScene, isDark, isPlain, isReadOnly, title } = current;
		const { problems, scene } = sceneIn(current);
		return {
			followsScene,
			isAnimated: !matchMedia("(prefers-reduced-motion: reduce)").matches,
			isDark,
			isPlain,
			isReadOnly,
			title,
			canvasId: `${key}-canvas`,
			keys: "focused",
			openingCamera,
			openingNotice: isReadOnly ? null : (problemsText(problems) ?? null),
			opensFiles: "in-place",
			resetLabel: null,
			scene,
		};
	};
	let latest = settings;
	let send: ((settings: EditorSettings) => void) | undefined;
	const running = Effect.runFork(
		Effect.scoped(
			Effect.gen(function* () {
				const root = yield* BrowserHost.mountEffect(SceneEditor, propsFor(latest), container, {
					fallback: (_failure, h) =>
						h.p
							.class("sketchi-excalidraw-scene-canvas__loading")
							.attr("role", "alert")
							.children("Canvas unavailable"),
					head: false,
					key,
					onEmit: (event) => {
						if (event._tag === "Changed") onSceneChange(reportedScene(event));
					},
				});
				send = (current) => root.setProps(propsFor(current));
				send(latest);
				return yield* Effect.never;
			}),
		),
	);
	return {
		close: () => {
			send = undefined;
			Effect.runFork(Fiber.interrupt(running));
			container.remove();
		},
		update: (current) => {
			latest = current;
			send?.(current);
		},
	};
}
