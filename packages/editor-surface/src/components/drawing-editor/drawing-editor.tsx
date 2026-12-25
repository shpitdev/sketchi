import type { ExcalidrawScene } from "@sketchi/drawing/excalidraw";
import { useEffect, useEffectEvent, useId, useRef } from "react";

import {
	type DrawingEditorOptions,
	type HostedEditor,
	editorSettings,
	hostSceneEditor,
} from "./scene-editor-host";

export interface DrawingEditorProps extends DrawingEditorOptions {
	revision?: number | string;
}

export function DrawingEditor({
	onSceneChange,
	revision = "scene",
	...options
}: DrawingEditorProps) {
	const id = useId();
	const hostRef = useRef<HTMLDivElement | null>(null);
	const editorRef = useRef<HostedEditor | null>(null);
	const report = useEffectEvent((changed: ExcalidrawScene) => onSceneChange?.(changed));
	const settings = editorSettings(options);
	const { followsScene, isDark, isPlain, isReadOnly, title } = settings;
	const open = useEffectEvent((host: HTMLElement) =>
		hostSceneEditor(host, `${id}${revision}`, options.openingCamera ?? null, settings, report),
	);
	const update = useEffectEvent(() => editorRef.current?.update(settings));
	const followed = followsScene ? settings.stored : null;

	// oxlint-disable-next-line sketchi/no-react-effects -- starts and stops the Effect UI editor, which owns the element it adds
	useEffect(() => {
		const host = hostRef.current;
		if (!host) return undefined;
		const editor = open(host);
		editorRef.current = editor;
		return () => {
			editorRef.current = null;
			editor.close();
		};
	}, [revision]);

	// oxlint-disable-next-line sketchi/no-react-effects -- hands changed settings to the running editor, so its edits and undo history survive
	useEffect(() => {
		update();
	}, [followed, isDark, title, isReadOnly, isPlain]);

	return (
		<section
			aria-label={title}
			className="sketchi-excalidraw-scene-canvas"
			data-view-mode={isReadOnly}
			data-testid="excalidraw-scene-canvas"
		>
			<div className="sketchi-excalidraw-scene-canvas__host" ref={hostRef} />
			{followsScene ? null : (
				<div className="sketchi-excalidraw-scene-canvas__loading">Loading canvas</div>
			)}
		</section>
	);
}
