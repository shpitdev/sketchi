import { EXCALIDRAW_ASSET_PATH } from "./drawing-fonts";

/**
 * Font faces are registered on first use, so the asset path must be set before the module is first
 * imported. Without it Excalidraw loads its fonts from a public CDN.
 */
export function loadExcalidraw(): Promise<typeof import("@excalidraw/excalidraw")> {
	window.EXCALIDRAW_ASSET_PATH ??= EXCALIDRAW_ASSET_PATH;
	return import("@excalidraw/excalidraw");
}
