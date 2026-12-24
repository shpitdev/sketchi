import {
	createExcalidrawFile,
	SKETCHI_FILE_SOURCE,
	storedAppState,
} from "@sketchi/drawing/excalidraw";
import { withNativeArrowLabels } from "@sketchi/drawing/svg";

import { ringedEnds } from "./end-marks";
import { withoutElements } from "./scene-edits";
import { copiedIds } from "./scene-insert";
import { type DrawingScene, ownerOf } from "./scene-elements";

/** The images these elements show. */
const filesOf = ({ elements, files }: DrawingScene): DrawingScene["files"] =>
	Object.fromEntries(
		elements.flatMap(({ fileId }) =>
			typeof fileId === "string" && Object.hasOwn(files, fileId) ? [[fileId, files[fileId]]] : [],
		),
	);

const savedBefore = new WeakMap<DrawingScene, DrawingScene>();

/** The drawing to store: without the images whose last use was deleted since it was opened. */
export function savedScene(scene: DrawingScene, opened: DrawingScene): DrawingScene {
	const known = savedBefore.get(scene);
	if (known) return known;
	const used = filesOf(scene);
	const usedAtFirst = filesOf(opened);
	const kept = Object.entries(scene.files).filter(
		([id]) => Object.hasOwn(used, id) || !Object.hasOwn(usedAtFirst, id),
	);
	const saved =
		kept.length === Object.keys(scene.files).length
			? scene
			: { ...scene, files: Object.fromEntries(kept) };
	savedBefore.set(scene, saved);
	return saved;
}

export const excalidrawFileText = (scene: DrawingScene): string =>
	JSON.stringify(
		createExcalidrawFile(
			withNativeArrowLabels({
				appState: storedAppState(scene.appState),
				elements: scene.elements,
				files: filesOf(scene),
			}),
		),
		null,
		2,
	);

export interface ClipboardDrawing {
	readonly count: number;
	readonly text: string;
}

/** What Excalidraw itself puts on the clipboard, so a paste there makes native, editable elements. */
export function clipboardDrawing(
	scene: DrawingScene,
	selection: ReadonlySet<string>,
): ClipboardDrawing {
	const ids =
		selection.size === 0
			? new Set(scene.elements.map(({ id }) => id))
			: copiedIds(scene, selection);
	const kept = new Set(ids);
	for (const { ring, table } of ringedEnds(scene, ids))
		if (!ids.has(table.id)) kept.delete(ring.id);
	// Excalidraw would keep references to elements outside the copy pointing at nothing.
	const copy = withNativeArrowLabels(
		withoutElements(scene, new Set(scene.elements.flatMap(({ id }) => (kept.has(id) ? [] : [id])))),
	);
	return {
		count: copy.elements.filter((element) => ownerOf(copy, element) === undefined).length,
		text: JSON.stringify({
			type: "excalidraw/clipboard",
			source: SKETCHI_FILE_SOURCE,
			elements: copy.elements,
			files: filesOf(copy),
		}),
	};
}
