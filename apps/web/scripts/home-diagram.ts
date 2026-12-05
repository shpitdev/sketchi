/**
 * Writes public/media/home-diagram.svg, the diagram the home page shows
 * before a visitor edits it.
 *
 * home-diagram.excalidraw is real Sketchi output, unchanged. `sketchi generate`
 * drew it for the prompt in home-diagram-data.ts; scripts/diagrams/home-diagram.json
 * is the document it drew, so a new export keeps the drawing:
 *
 *   sketchi create --file apps/web/scripts/diagrams/home-diagram.json
 *   sketchi export latest --format excalidraw --dest apps/web/public/media/home-diagram.excalidraw
 *
 * The SVG is Excalidraw's own export of that scene, so it matches the canvas the
 * page loads in its place. Excalidraw subsets and inlines Excalifont into it,
 * which an SVG drawn by an <img> needs. Replace the scene, then run
 * `pnpm nx run web:home-diagram`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

import { installHeadlessDom } from "@sketchi/drawing/headless-dom";

import { HOME_DIAGRAM } from "../src/components/home-diagram/home-diagram-data";

const media = resolve(import.meta.dirname, "../public/media");
const require = createRequire(import.meta.url);
const excalidrawFonts = join(dirname(require.resolve("@excalidraw/excalidraw")), "fonts");

installExportDom();
const { exportToSvg, restore } = await import("@excalidraw/excalidraw");

const file = JSON.parse(readFileSync(resolve(media, "home-diagram.excalidraw"), "utf8"));
const restored = restore(file, null, null);
const svg = await exportToSvg({
	elements: restored.elements,
	appState: {
		...restored.appState,
		exportBackground: false,
		exportEmbedScene: false,
		exportWithDarkMode: false,
	},
	files: restored.files,
	exportPadding: HOME_DIAGRAM.padding,
});
svg.setAttribute("role", "img");
const title = svg.ownerDocument.createElement("title");
title.textContent = HOME_DIAGRAM.alt;
svg.prepend(title);

// Excalidraw places each element at (x - origin.x, y - origin.y) in the export.
const [first] = restored.elements;
const [, left = "", top = ""] =
	/translate\(([-\d.]+) ([-\d.]+)\)/u.exec(
		svg.querySelector("g[transform]")?.getAttribute("transform") ?? "",
	) ?? [];
const exported = {
	width: Number(svg.getAttribute("width")),
	height: Number(svg.getAttribute("height")),
	origin: { x: (first?.x ?? 0) - Number(left), y: (first?.y ?? 0) - Number(top) },
};
const expected = {
	width: HOME_DIAGRAM.width,
	height: HOME_DIAGRAM.height,
	origin: HOME_DIAGRAM.origin,
};
if (JSON.stringify(exported) !== JSON.stringify(expected)) {
	throw new Error(
		`The export is ${JSON.stringify(exported)}; set HOME_DIAGRAM's width, height and origin to match.`,
	);
}
writeFileSync(resolve(media, "home-diagram.svg"), `${svg.outerHTML}\n`);

/**
 * Excalidraw's headless DOM, with font files from the installed package instead of a CDN.
 */
function installExportDom(): void {
	installHeadlessDom("https://sketchi.app/");
	Object.defineProperty(window, "EXCALIDRAW_ASSET_PATH", {
		configurable: true,
		value: "https://sketchi.app/",
	});
	const realFetch = globalThis.fetch;
	Object.defineProperty(globalThis, "fetch", {
		configurable: true,
		value: async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = new URL(input instanceof Request ? input.url : String(input));
			if (url.origin === "https://sketchi.app" && url.pathname.startsWith("/fonts/")) {
				return new Response(
					readFileSync(join(excalidrawFonts, url.pathname.slice("/fonts/".length))),
					{
						headers: { "content-type": "font/woff2" },
					},
				);
			}
			return realFetch(input, init);
		},
	});
}
