import { defineConfig } from "vite";

import { viteCacheDir, workerVitePlugin } from "../../tools/build-config/worker-vite";

export default defineConfig({
	root: new URL(".", import.meta.url).pathname,
	cacheDir: viteCacheDir("editor"),
	publicDir: new URL("./public", import.meta.url).pathname,
	plugins: [workerVitePlugin("editor")],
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
	resolve: {
		alias: [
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
		],
	},
});
