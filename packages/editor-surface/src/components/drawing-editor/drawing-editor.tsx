import type { ExcalidrawScene } from "@sketchi/drawing/excalidraw";
import { useEffect, useEffectEvent, useId, useRef } from "react";

import { type HostedEditor, hostSceneEditor } from "./scene-editor-host";

export interface DrawingEditorProps {
	onSceneChange?: (scene: ExcalidrawScene) => void;
	revision?: number | string;
	scene: ExcalidrawScene;
	theme?: "dark" | "light";
	title: string;
	viewModeEnabled?: boolean;
	zenModeEnabled?: boolean;
}

export function DrawingEditor({
	onSceneChange,
	revision = "scene",
	scene,
	theme = "light",
	title,
	viewModeEnabled = false,
	zenModeEnabled = true,
}: DrawingEditorProps) {
	const id = useId();
	const hostRef = useRef<HTMLDivElement | null>(null);
	const editorRef = useRef<HostedEditor | null>(null);
	const isDark = theme === "dark";
	const report = useEffectEvent((changed: ExcalidrawScene) => onSceneChange?.(changed));
	const open = useEffectEvent((container: HTMLElement) =>
		hostSceneEditor(
			container,
			`${id}${revision}`,
			scene,
			{ isDark, isPlain: zenModeEnabled, isReadOnly: viewModeEnabled, title },
			report,
		),
	);

	// oxlint-disable-next-line sketchi/no-react-effects -- starts and stops the Effect UI editor, which owns the element it is given
	useEffect(() => {
		const host = hostRef.current;
		if (!host) return undefined;
		const container = document.createElement("div");
		container.className = "sketchi-excalidraw-scene-canvas__host";
		host.append(container);
		const editor = open(container);
		editorRef.current = editor;
		return () => {
			editorRef.current = null;
			editor.close();
			container.remove();
		};
	}, [revision]);

	// oxlint-disable-next-line sketchi/no-react-effects -- hands changed settings to the running editor, so its edits and undo history survive
	useEffect(() => {
		editorRef.current?.update({
			isDark,
			isPlain: zenModeEnabled,
			isReadOnly: viewModeEnabled,
			title,
		});
	}, [isDark, title, viewModeEnabled, zenModeEnabled]);

	return (
		<section
			aria-label={title}
			className="sketchi-excalidraw-scene-canvas"
			data-view-mode={viewModeEnabled}
			data-testid="excalidraw-scene-canvas"
		>
			<div className="sketchi-excalidraw-scene-canvas__host" ref={hostRef} />
			<div className="sketchi-excalidraw-scene-canvas__loading">Loading canvas</div>
		</section>
	);
}
