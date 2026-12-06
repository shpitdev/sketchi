import { Schema } from "effect";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { initResvg } from "@sketchi/social-card";

import { catalogCommonWords, loadCommonEnglishWords } from "../src/common-words-generation";
import {
	buildIconCatalog,
	IconSourceData,
	type SourceIcon,
	shippedSourceIcons,
} from "../src/manifest-generation";
import { measureIconColor } from "../src/icon-color-render";

const packageRoot = resolve(import.meta.dirname, "..");
const sourcePath = resolve(packageRoot, "pipeline-output/review/review-data.json");
const catalogPath = resolve(packageRoot, "src/generated/icon-catalog.json");
const commonWordsPath = resolve(packageRoot, "src/generated/common-words.json");
const SVG_URL_PREFIX = "/output/upload-ready/svg/";

const source = Schema.decodeUnknownSync(Schema.fromJsonString(IconSourceData))(
	await readFile(sourcePath, "utf8"),
);

// Classify every mark from its SVG, so the manifest says how it meets light and dark surfaces.
await initResvg();
// A folded mark ships under another product's slug, so only shipped marks are measured.
const shipped = new Set(shippedSourceIcons(source.icons));
const icons: SourceIcon[] = [];
for (const icon of source.icons) {
	if (!shipped.has(icon)) {
		icons.push(icon);
		continue;
	}
	if (!icon.urlPath.startsWith(SVG_URL_PREFIX)) {
		throw new Error(`Icon source ${icon.urlPath} is outside the SVG directory.`);
	}
	const file = resolve(packageRoot, "svg", icon.urlPath.slice(SVG_URL_PREFIX.length));
	icons.push({ ...icon, color: measureIconColor(await readFile(file, "utf8"), icon.urlPath) });
}
const generated = buildIconCatalog({ ...source, icons });

await mkdir(dirname(catalogPath), { recursive: true });
await writeFile(catalogPath, `${JSON.stringify(generated)}\n`, "utf8");
await writeFile(
	commonWordsPath,
	`${JSON.stringify(catalogCommonWords(generated.manifest.icons, loadCommonEnglishWords()))}\n`,
	"utf8",
);

process.stdout.write(`Generated ${generated.manifest.summary.totalIcons} catalog icons.\n`);
