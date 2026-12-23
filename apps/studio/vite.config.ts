import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

import { clientServerBoundary } from "../../tools/build-config/client-server-boundary";
import { excalidrawFonts } from "../../tools/build-config/excalidraw-fonts";
import { viteCacheDir, workerVitePlugin } from "../../tools/build-config/worker-vite";

export default defineConfig({
	root: new URL(".", import.meta.url).pathname,
	environments: {
		ssr: {
			build: {
				// Keep Worker stack mappings within Cloudflare's 60 MiB limit.
				// Original source text remains in the matching repository/dependency revision.
				rolldownOptions: { output: { sourcemapExcludeSources: true } },
			},
		},
	},
	cacheDir: viteCacheDir("studio"),
	publicDir: new URL("./public", import.meta.url).pathname,
	plugins: [
		excalidrawFonts(),
		clientServerBoundary("studio"),
		workerVitePlugin("studio"),
		tanstackStart({
			router: {
				quoteStyle: "double",
				semicolons: true,
			},
			srcDirectory: "src",
		}),
		react(),
		tailwindcss(),
	],
	resolve: {
		alias: [
			{
				find: "@sketchi/diagram-generation",
				replacement: new URL(
					"../../packages/diagram-generation/src/",
					import.meta.url,
				).pathname.slice(0, -1),
			},
			{
				find: "@sketchi/diagrams",
				replacement: new URL("../../packages/diagrams/src/", import.meta.url).pathname.slice(0, -1),
			},
			{
				find: "@sketchi/cloudflare",
				replacement: new URL("../../packages/cloudflare/src/", import.meta.url).pathname.slice(
					0,
					-1,
				),
			},
			{
				find: /^@\//,
				replacement: new URL("./src/", import.meta.url).pathname,
			},
			{
				find: /^@sketchi\/ui\/(.*)$/,
				replacement: `${new URL("../../packages/ui/src/", import.meta.url).pathname}$1`,
			},
			{
				find: "@sketchi/drawing/excalidraw",
				replacement: new URL("../../packages/drawing/src/excalidraw/index.ts", import.meta.url)
					.pathname,
			},
			{
				find: "@sketchi/icon-draw/http-api",
				replacement: new URL("../../packages/icons/draw/src/http-api.ts", import.meta.url).pathname,
			},
			{
				find: "@sketchi/icon-draw",
				replacement: new URL("../../packages/icons/draw/src/index.ts", import.meta.url).pathname,
			},
			{
				find: "@sketchi/drawing/svg",
				replacement: new URL("../../packages/drawing/src/svg/index.ts", import.meta.url).pathname,
			},
			{
				find: "@sketchi/editor-surface/scene-image",
				replacement: new URL("../../packages/editor-surface/src/scene-image.ts", import.meta.url)
					.pathname,
			},
			{
				find: "@sketchi/editor-surface/styles.css",
				replacement: new URL("../../packages/editor-surface/src/styles.css", import.meta.url)
					.pathname,
			},
			{
				find: "@sketchi/editor-surface",
				replacement: new URL("../../packages/editor-surface/src/index.ts", import.meta.url)
					.pathname,
			},
		],
	},
});
