/**
 * Excalidraw's own SVG export in Node, rasterized by resvg: what the draw
 * service's harness page does with a browser canvas, in the headless DOM the
 * CLI's PNG export uses.
 */
/* oxlint-disable no-restricted-imports -- The native canvas adapter resolves the installed Excalidraw and resvg packages and loads their local font and WASM assets for offline export. */
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
/* oxlint-enable no-restricted-imports */
import { dirname, join } from "node:path";

import type { IconScene } from "@sketchi/icon-draw";
import { initWasm, Resvg, type ResvgRenderOptions } from "@resvg/resvg-wasm";
import { installHeadlessDom } from "@sketchi/drawing/headless-dom";

const require = createRequire(import.meta.url);

const excalifontDirectory = join(
	dirname(require.resolve("@excalidraw/excalidraw")),
	"fonts/Excalifont",
);

let fonts: ResvgRenderOptions | undefined;
/** resvg options that draw text in Excalifont, as Excalidraw does. */
export function excalifontOptions(): ResvgRenderOptions {
	fonts ??= {
		font: {
			defaultFontFamily: "Excalifont",
			fontBuffers: readdirSync(excalifontDirectory)
				.filter((file) => file.endsWith(".woff2"))
				.sort()
				.map((file) => new Uint8Array(readFileSync(join(excalifontDirectory, file)))),
		},
		shapeRendering: 2,
		textRendering: 2,
	};
	return fonts;
}

let resvg: Promise<void> | undefined;
/** Load resvg's WebAssembly once per process. */
export function initializeResvg(): Promise<void> {
	resvg ??= initWasm(readFileSync(require.resolve("@resvg/resvg-wasm/index_bg.wasm")));
	return resvg;
}

let excalidraw: Promise<typeof import("@excalidraw/excalidraw")> | undefined;
function loadExcalidraw() {
	if (!excalidraw) {
		installHeadlessDom();
		excalidraw = import("@excalidraw/excalidraw");
	}
	return excalidraw;
}

/** Rasterize SVG markup to PNG bytes at its own size. */
export function svgPng(svg: string): Uint8Array {
	const rasterizer = new Resvg(svg, excalifontOptions());
	try {
		const rendered = rasterizer.render();
		try {
			return Uint8Array.from(rendered.asPng());
		} finally {
			rendered.free();
		}
	} finally {
		rasterizer.free();
	}
}

/** An Excalidraw scene exported on white, as Excalidraw's PNG export frames it. */
export async function exportScenePng(
	scene: IconScene,
	options: {
		readonly padding: number;
		readonly scale: number;
		readonly backgroundColor: string;
		/** Excalidraw's dark theme, as its canvas and export draw it. */
		readonly darkMode?: boolean;
	},
): Promise<Uint8Array> {
	const [{ exportToSvg, restore }] = await Promise.all([loadExcalidraw(), initializeResvg()]);
	const restored = restore(
		{
			elements: scene.elements as never,
			appState: scene.appState as never,
			files: scene.files as never,
		},
		null,
		null,
	);
	const svg = await exportToSvg({
		elements: restored.elements,
		appState: {
			...restored.appState,
			exportBackground: true,
			exportEmbedScene: false,
			exportScale: options.scale,
			exportWithDarkMode: options.darkMode ?? false,
			viewBackgroundColor: options.backgroundColor,
		},
		files: restored.files,
		exportPadding: options.padding,
		reuseImages: false,
		skipInliningFonts: true,
	});
	return svgPng(svg.outerHTML);
}
