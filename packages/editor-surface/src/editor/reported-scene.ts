import { type ExcalidrawScene, storedAppState } from "@sketchi/drawing/excalidraw";

import type { EditorEvents } from "./editor-model";

/** A changed drawing as Excalidraw stores it, with the view and the selection its reader has. */
export const reportedScene = ({
	camera,
	scene,
	selection,
}: Extract<EditorEvents, { readonly _tag: "Changed" }>): ExcalidrawScene => ({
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
