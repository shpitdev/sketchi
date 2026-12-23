import { FONT_FILES } from "@sketchi/drawing/svg";

declare global {
	interface Window {
		EXCALIDRAW_ASSET_PATH?: string | string[];
	}
}

/** The URL above `fonts/`. A page serving its fonts elsewhere sets `window.EXCALIDRAW_ASSET_PATH`. */
export const EXCALIDRAW_ASSET_PATH = "/";

export function fontUrl(file: string): string {
	const [base = EXCALIDRAW_ASSET_PATH] = [window.EXCALIDRAW_ASSET_PATH ?? []].flat();
	const directory = new URL(base.endsWith("/") ? base : `${base}/`, window.location.href);
	return new URL(`fonts/${file}`, directory).href;
}

/** Registers the fonts drawings are written in, apart from those the page's stylesheet already has. */
export function registerDrawingFonts(): void {
	const registered = new Set([...document.fonts].map(({ family }) => family.replaceAll('"', "")));
	for (const { family, file, unicodeRange } of FONT_FILES)
		if (!registered.has(family))
			document.fonts.add(
				new FontFace(family, `url("${fontUrl(file)}")`, { display: "swap", unicodeRange }),
			);
}
