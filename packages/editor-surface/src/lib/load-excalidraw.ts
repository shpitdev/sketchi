declare global {
	interface Window {
		EXCALIDRAW_ASSET_PATH?: string | string[];
	}
}

// Excalidraw falls back to the esm.sh CDN when its fonts fail to load from this path.
// Each surface serves them at `/fonts/<Family>/<file>` through the `excalidrawFonts`
// Vite plugin (tools/build-config/excalidraw-fonts.ts).
export const EXCALIDRAW_ASSET_PATH = "/";

// Font faces are registered on first use, so the asset path must be set before the
// module is first imported.
export function loadExcalidraw(): Promise<typeof import("@excalidraw/excalidraw")> {
	window.EXCALIDRAW_ASSET_PATH ??= EXCALIDRAW_ASSET_PATH;
	return import("@excalidraw/excalidraw");
}
