import { Resvg, initWasm, type ResvgRenderOptions } from "@resvg/resvg-wasm";
import { EXCALIFONT_FILES, fontFaceRule, fontFilesFor, sceneSvg } from "@sketchi/drawing/svg";

import type { StoredDrawing } from "./image-renderer";
import { PNG_EXPORT_PADDING } from "./limits";

declare const __SKETCHI_FONTS_BASE64__: Readonly<Record<string, string>>;
declare const __SKETCHI_RESVG_WASM_BASE64__: string;

const rasterOptions: ResvgRenderOptions = {
	font: {
		defaultFontFamily: "Excalifont",
		fontBuffers: EXCALIFONT_FILES.map(({ file }) =>
			Uint8Array.from(Buffer.from(__SKETCHI_FONTS_BASE64__[file] ?? "", "base64")),
		),
	},
	shapeRendering: 2,
	textRendering: 2,
};

const drawn = ({ excalidraw, scene }: StoredDrawing, title: string | undefined, fontCss?: string) =>
	sceneSvg(excalidraw, {
		padding: PNG_EXPORT_PADDING,
		...(scene ? { backgroundColor: scene.backgroundColor } : {}),
		...(fontCss === undefined ? {} : { fontCss }),
		...(title === undefined ? {} : { title }),
	});

export const drawingToRasterize = (drawing: StoredDrawing, title: string | undefined) =>
	drawn(drawing, title);

/** An SVG file that carries its own fonts, so it looks the same wherever it opens. */
export function svgFile(drawing: StoredDrawing, title: string | undefined): Uint8Array {
	const fontCss = fontFilesFor(drawing.excalidraw.elements, title)
		.flatMap((font) => {
			const base64 = __SKETCHI_FONTS_BASE64__[font.file];
			return base64 === undefined ? [] : [fontFaceRule(font, base64)];
		})
		.join("");
	return new TextEncoder().encode(drawn(drawing, title, fontCss).markup());
}

let resvgInitialization: Promise<void> | undefined;
function initializeResvg(): Promise<void> {
	resvgInitialization ??= initWasm(
		WebAssembly.compile(Uint8Array.from(Buffer.from(__SKETCHI_RESVG_WASM_BASE64__, "base64"))),
	);
	return resvgInitialization;
}

export async function rasterizedPng(svgMarkup: string): Promise<Uint8Array> {
	await initializeResvg();
	const rasterizer = new Resvg(svgMarkup, rasterOptions);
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
