/**
 * home-diagram.excalidraw is real Sketchi output, unchanged. `sketchi generate`
 * drew it for the prompt in home-diagram-data.ts; scripts/diagrams/home-diagram.json
 * is the document it drew, so a new export keeps the drawing:
 *
 *   sketchi create --file apps/web/scripts/diagrams/home-diagram.json
 *   sketchi export latest --format excalidraw --dest apps/web/public/media/home-diagram.excalidraw
 *
 * The SVG is drawn with the same strokes as the editor the page loads in its
 * place, and carries its own font, which an SVG shown by an <img> needs.
 * Replace the scene, then run `pnpm nx run web:home-diagram`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

import { ExcalidrawFile } from "@sketchi/drawing/excalidraw";
import { fontFaceRule, fontFilesFor, sceneSvg } from "@sketchi/drawing/svg";
import { Schema } from "effect";

import { HOME_DIAGRAM } from "../src/components/home-diagram/home-diagram-data";

const media = resolve(import.meta.dirname, "../public/media");
const require = createRequire(import.meta.url);

const scene = Schema.decodeUnknownSync(Schema.fromJsonString(ExcalidrawFile))(
	readFileSync(resolve(media, "home-diagram.excalidraw"), "utf8"),
);
const fontCss = fontFilesFor(scene.elements)
	.map((font) =>
		fontFaceRule(
			font,
			readFileSync(require.resolve(`@sketchi/drawing/fonts/${font.file}`)).toString("base64"),
		),
	)
	.join("");
const { height, markup, width } = sceneSvg(scene, { fontCss, padding: HOME_DIAGRAM.padding });
const svg = markup();

// Each element is placed at (x - origin.x, y - origin.y) in the image.
const [first] = scene.elements;
const [, left = "", top = ""] = /translate\(([-\d.]+) ([-\d.]+)\)/u.exec(svg) ?? [];
const drawn = {
	width,
	height,
	origin: { x: Number(first?.["x"]) - Number(left), y: Number(first?.["y"]) - Number(top) },
};
const expected = {
	width: HOME_DIAGRAM.width,
	height: HOME_DIAGRAM.height,
	origin: HOME_DIAGRAM.origin,
};
if (JSON.stringify(drawn) !== JSON.stringify(expected)) {
	throw new Error(
		`The image is ${JSON.stringify(drawn)}; set HOME_DIAGRAM's width, height and origin to match.`,
	);
}
writeFileSync(
	resolve(media, "home-diagram.svg"),
	`${svg.replace(/^<svg ([^>]*)>/u, `<svg role="img" $1><title>${HOME_DIAGRAM.alt}</title>`)}\n`,
);
