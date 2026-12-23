import { ExcalidrawFile, ExcalidrawScene } from "@sketchi/drawing/excalidraw";
import { restoredElements } from "@sketchi/drawing/svg";
import { Predicate, Schema } from "effect";

const GRID_SIZE = 20;
const GRID_STEP = 5;

const gridNumber = (value: unknown, fallback: number) =>
	Predicate.isNumber(value) ? Math.min(100, Math.max(1, Math.round(value))) : fallback;

/** A shared drawing as Excalidraw would save it again after opening it. */
export function restoredFile({ appState, elements, files }: ExcalidrawScene): ExcalidrawFile {
	return {
		type: "excalidraw",
		version: 2,
		source: "https://sketchi.app",
		elements: restoredElements(elements),
		appState: {
			gridSize: gridNumber(appState["gridSize"], GRID_SIZE),
			gridStep: gridNumber(appState["gridStep"], GRID_STEP),
			gridModeEnabled: appState["gridModeEnabled"] ?? false,
			viewBackgroundColor: appState["viewBackgroundColor"] ?? "#ffffff",
			lockedMultiSelections: appState["lockedMultiSelections"] ?? {},
		},
		files: files ?? {},
	};
}

export const decodeSharedScene = Schema.decodeUnknownEffect(ExcalidrawScene);
