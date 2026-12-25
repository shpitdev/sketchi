import {
	type DrawingEditorOptions,
	type EditorSettings,
	type HostedEditor,
	editorSettings,
	hostSceneEditor,
} from "./scene-editor-host";

export interface MountedDrawingEditor {
	/**
	 * Takes the full options again. Settings changes keep edits and undo history, but a followed
	 * replacement scene resets them. `openingCamera` is read only on mount.
	 */
	readonly update: (options: DrawingEditorOptions) => void;
	/** Stops the editor and removes everything it added to the element. */
	readonly close: () => void;
}

let mounted = 0;

export function mountDrawingEditor(
	element: HTMLElement,
	options: DrawingEditorOptions,
): MountedDrawingEditor {
	const page = element.ownerDocument;
	const section = page.createElement("section");
	section.className = "sketchi-excalidraw-scene-canvas";
	section.dataset.testid = "excalidraw-scene-canvas";
	const host = page.createElement("div");
	host.className = "sketchi-excalidraw-scene-canvas__host";
	const loading = page.createElement("div");
	loading.className = "sketchi-excalidraw-scene-canvas__loading";
	loading.textContent = "Loading canvas";
	section.append(host);
	let latest = options;
	const show = ({ followsScene, isReadOnly, title }: EditorSettings) => {
		section.setAttribute("aria-label", title);
		section.dataset.viewMode = String(isReadOnly);
		if (followsScene) loading.remove();
		else section.append(loading);
	};
	const settings = editorSettings(options);
	show(settings);
	element.append(section);
	let editor: HostedEditor | null = hostSceneEditor(
		host,
		`sketchi-editor-${++mounted}`,
		options.openingCamera ?? null,
		settings,
		(changed) => latest.onSceneChange?.(changed),
	);
	return {
		update: (current) => {
			if (!editor) return;
			latest = current;
			const changed = editorSettings(current);
			show(changed);
			editor.update(changed);
		},
		close: () => {
			editor?.close();
			editor = null;
			section.remove();
		},
	};
}
