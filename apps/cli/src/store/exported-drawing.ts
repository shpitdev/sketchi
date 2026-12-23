import type { ExcalidrawFile } from "@sketchi/drawing/excalidraw";
import { withNativeArrowLabels } from "@sketchi/drawing/svg";

import type { DiagramAuthority } from "../contracts";

/**
 * A stored drawing as it leaves the store. Excalidraw wrote a detached one, so its labels stay as
 * they are and the file says so: a reader takes a label's place from its arrow, not from the label.
 */
export const exportedDrawing = (
	file: ExcalidrawFile,
	authority: DiagramAuthority,
): ExcalidrawFile =>
	authority === "detached"
		? { ...file, source: "https://excalidraw.com" }
		: withNativeArrowLabels(file);
