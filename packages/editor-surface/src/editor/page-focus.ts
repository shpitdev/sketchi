import type { EditorProps } from "./editor-model";

export const typesText = (target: EventTarget | null) =>
	target instanceof HTMLInputElement ||
	target instanceof HTMLTextAreaElement ||
	(target instanceof HTMLElement && target.isContentEditable);

export const hasSelectedText = () => {
	const selection = document.getSelection();
	return selection !== null && !selection.isCollapsed;
};

export const clearPageText = () => document.getSelection()?.removeAllRanges();

export const isInEditor = (canvas: HTMLElement, target: Node | null) =>
	canvas.parentElement?.contains(target) === true;

export const takesKeys = (canvas: HTMLElement, keys: EditorProps["keys"]) =>
	keys === "page" || (keys === "focused" && isInEditor(canvas, document.activeElement));
