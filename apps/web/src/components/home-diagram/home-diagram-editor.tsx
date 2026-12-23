import { DrawingEditor, type DrawingEditorProps } from "@sketchi/editor-surface";
import "@sketchi/editor-surface/canvas.css";

import { HOME_DIAGRAM } from "./home-diagram-data";

export interface HomeDiagramEditorProps {
	revision: number;
	scene: DrawingEditorProps["scene"];
	/** How wide the image is on the page, in CSS pixels. */
	width: number;
}

/** Opens exactly where the image drew the diagram, so nothing jumps as it takes the image's place. */
export function HomeDiagramEditor({ revision, scene, width }: HomeDiagramEditorProps) {
	const prefersStillness = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
	return (
		<DrawingEditor
			{...(prefersStillness
				? {}
				: { openingCamera: { ...HOME_DIAGRAM.origin, zoom: width / HOME_DIAGRAM.width } })}
			revision={revision}
			scene={scene}
			title={HOME_DIAGRAM.title}
			zenModeEnabled={false}
		/>
	);
}
