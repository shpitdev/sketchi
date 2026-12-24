import { type ExcalidrawScene, storedAppState } from "@sketchi/drawing/excalidraw";
import { Effect, Fiber } from "effect";
import { BrowserHost } from "effect/ui/html";

import type { Camera, EditorEvents, EditorProps } from "../../editor/editor-model";
import { SceneEditor } from "../../editor/scene-editor";
import { registerDrawingFonts } from "../../lib/drawing-fonts";
import { openedScene, problemsText } from "../../scene/opened-scene";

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

export interface HostedEditor {
	readonly close: () => void;
	readonly update: (settings: EditorSettings) => void;
}

type SceneChange = Extract<EditorEvents, { readonly _tag: "Changed" }>;

const reportedScene = ({ camera, scene, selection }: SceneChange): ExcalidrawScene => ({
	appState: {
		...storedAppState(scene.appState),
		scrollX: -camera.x,
		scrollY: -camera.y,
		selectedElementIds: Object.fromEntries(selection.map((id) => [id, true])),
		zoom: { value: camera.zoom },
	},
	elements: scene.elements,
	files: scene.files,
});

/** Runs the Effect UI editor inside an element that React leaves alone. */
export function hostSceneEditor(
	container: HTMLElement,
	key: string,
	openingCamera: Camera | null,
	settings: EditorSettings,
	onSceneChange: (scene: ExcalidrawScene) => void,
): HostedEditor {
	registerDrawingFonts();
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
		close: () => void Effect.runFork(Fiber.interrupt(running)),
		update: (current) => {
			latest = current;
			send?.(current);
		},
	};
}
