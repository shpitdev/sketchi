/* oxlint-disable no-restricted-imports -- The native canvas adapter loads the drawing package's fonts and the installed resvg WASM for offline export. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
/* oxlint-enable no-restricted-imports */

import type { IconScene } from "@sketchi/icon-draw";
import { initWasm, Resvg, type ResvgRenderOptions } from "@resvg/resvg-wasm";
import { EXCALIFONT_FILES, sceneSvg } from "@sketchi/drawing/svg";

const require = createRequire(import.meta.url);

let fonts: ResvgRenderOptions | undefined;
function excalifontOptions(): ResvgRenderOptions {
	fonts ??= {
		font: {
			defaultFontFamily: "Excalifont",
			fontBuffers: EXCALIFONT_FILES.map(
				({ file }) =>
					new Uint8Array(readFileSync(require.resolve(`@sketchi/drawing/fonts/${file}`))),
			),
		},
		shapeRendering: 2,
		textRendering: 2,
	};
	return fonts;
}

let resvg: Promise<void> | undefined;
export function initializeResvg(): Promise<void> {
	resvg ??= initWasm(readFileSync(require.resolve("@resvg/resvg-wasm/index_bg.wasm")));
	return resvg;
}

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

export async function exportScenePng(
	scene: IconScene,
	{
		scale,
		...drawing
	}: {
		readonly padding: number;
		readonly scale: number;
		readonly backgroundColor: string;
		readonly darkMode?: boolean;
	},
): Promise<Uint8Array> {
	await initializeResvg();
	return svgPng(sceneSvg(scene, drawing).markup(scale));
}
