import { Subscription } from "effect/ui";

import { clipboardDrawing } from "../scene/scene-clipboard";
import { deletedWith } from "../scene/scene-edits";
import type { DrawingScene } from "../scene/scene-elements";
import { EditorMessage } from "./editor-messages";
import type { EditorProps } from "./editor-model";
import { clearPageText, hasSelectedText, isInEditor, takesKeys, typesText } from "./page-focus";

interface EditedDrawing {
	readonly canvasId: string;
	readonly keys: EditorProps["keys"];
	readonly scene: DrawingScene;
	readonly selection: readonly string[];
}

/**
 * Copy, cut, paste, and Select all pressed outside the canvas. Each edits the drawing before its
 * browser event ends, as keys on the canvas do. A mount's messages wait in a queue, where the next
 * key would overtake them.
 * The clipboard is written inside the browser's own copy event, so no permission is needed.
 */
export const pageEdits = (drawing: EditedDrawing) =>
	Subscription.direct<EditedDrawing, EditorMessage>(
		"PageEdits",
		drawing.canvasId,
		drawing,
		(_context, { emit, enter }) => {
			const listening = new AbortController();
			const { signal } = listening;
			const withCanvas = (edit: (canvas: HTMLElement, latest: EditedDrawing) => void) =>
				enter((latest) => {
					const canvas = document.getElementById(latest.canvasId);
					if (canvas && takesKeys(canvas, latest.keys)) edit(canvas, latest);
				});
			const onCopy = (event: ClipboardEvent) =>
				withCanvas((_canvas, { scene, selection }) => {
					const isCut = event.type === "cut";
					if (!event.clipboardData || typesText(event.target) || hasSelectedText()) return;
					if (isCut && selection.length === 0) return;
					const selected = new Set(selection);
					const { count, text } = clipboardDrawing(
						scene,
						isCut ? deletedWith(scene, selected) : selected,
					);
					event.clipboardData.setData("text/plain", text);
					event.preventDefault();
					emit(EditorMessage.WroteClipboard({ count, isCut, text }));
				});
			const onPaste = (event: ClipboardEvent) =>
				withCanvas(() => {
					if (!event.clipboardData || typesText(event.target)) return;
					event.preventDefault();
					const text = event.clipboardData.getData("text/plain");
					const files = [...event.clipboardData.files];
					const drawings = files.filter(({ name }) => name.endsWith(".excalidraw"));
					if (text !== "") emit(EditorMessage.PastedText({ text }));
					else if (drawings.length > 0) emit(EditorMessage.ChoseFiles({ files: drawings }));
					else if (files.length > 0) emit(EditorMessage.PastedNothing());
				});
			const onSelectAll = (event: KeyboardEvent) => {
				if (event.key.toLowerCase() !== "a" || event.ctrlKey === event.metaKey) return;
				withCanvas((canvas, { keys }) => {
					if (event.target === canvas && !event.isComposing) clearPageText();
					if (event.altKey || event.shiftKey || event.isComposing || event.defaultPrevented) return;
					if (keys !== "page" || event.target !== document.body) return;
					const lastClicked = document.getSelection()?.anchorNode;
					if (lastClicked && !isInEditor(canvas, lastClicked)) return;
					event.preventDefault();
					clearPageText();
					canvas.focus({ preventScroll: true });
					emit(EditorMessage.SelectedAll());
				});
			};
			document.addEventListener("copy", onCopy, { signal });
			document.addEventListener("cut", onCopy, { signal });
			document.addEventListener("paste", onPaste, { signal });
			document.addEventListener("keydown", onSelectAll, { signal });
			return () => listening.abort();
		},
	);
