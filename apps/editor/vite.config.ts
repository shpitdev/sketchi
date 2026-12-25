import { defineConfig, type Plugin, runnerImport } from "vite";

import { viteCacheDir, workerVitePlugin } from "../../tools/build-config/worker-vite";

const alias = [
	{
		find: "@sketchi/diagrams",
		replacement: new URL("../../packages/diagrams/src/", import.meta.url).pathname.slice(0, -1),
	},
	{
		find: "@sketchi/drawing/excalidraw",
		replacement: new URL("../../packages/drawing/src/excalidraw/index.ts", import.meta.url)
			.pathname,
	},
	{
		find: "@sketchi/drawing/svg",
		replacement: new URL("../../packages/drawing/src/svg/index.ts", import.meta.url).pathname,
	},
	{
		find: "@sketchi/editor-surface/scene-editor",
		replacement: new URL("../../packages/editor-surface/src/editor/index.ts", import.meta.url)
			.pathname,
	},
];

/** Renders the samples here, so the browser downloads their scenes and not the diagram engine. */
const renderSamplesPlugin: Plugin = {
	name: "sketchi:render-samples",
	apply: "build",
	async load(id) {
		if (!id.endsWith("/samples/sample-diagrams.ts")) return;
		const { module } = await runnerImport<typeof import("./src/samples/sample-diagrams")>(id, {
			resolve: { alias, noExternal: /^@sketchi\// },
		});
		return `export const SAMPLE_FAMILIES = ${JSON.stringify(module.SAMPLE_FAMILIES)};`;
	},
};

export default defineConfig({
	root: new URL(".", import.meta.url).pathname,
	cacheDir: viteCacheDir("editor"),
	publicDir: new URL("./public", import.meta.url).pathname,
	plugins: [workerVitePlugin("editor"), renderSamplesPlugin],
	environments: {
		client: {
			build: {
				rolldownOptions: {
					input: ["index.html", "404.html"].map(
						(page) => new URL(`./${page}`, import.meta.url).pathname,
					),
				},
			},
		},
	},
	resolve: { alias },
});
