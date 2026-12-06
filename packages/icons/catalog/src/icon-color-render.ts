import { Resvg } from "@resvg/resvg-wasm";

import { iconColor } from "./color-mode";
import type { IconColor } from "./manifest";

// Build and test time only: the package build leaves this file out, so the
// browser entry never pulls in the renderer.

/** Marks are measured at this longest side: enough for thin strokes to count, fast for the whole catalog. */
const ICON_COLOR_RENDER_SIZE = 128;

/** Render an SVG on a transparent canvas and classify it. Call `initResvg` first. */
export function measureIconColor(svg: string, name: string): IconColor {
	const rendered = new Resvg(svg, {
		fitTo: { mode: "width", value: ICON_COLOR_RENDER_SIZE },
	}).render();
	try {
		const color = iconColor({
			data: rendered.pixels,
			width: rendered.width,
			height: rendered.height,
		});
		if (!color) throw new Error(`Icon ${name} draws nothing opaque.`);
		return color;
	} finally {
		rendered.free();
	}
}
