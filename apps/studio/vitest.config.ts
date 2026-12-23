import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
	plugins: [react()],
	test: {
		server: { deps: { inline: ["@cloudflare/codemode"] } },
		environment: "jsdom",
		globals: true,
		include: ["apps/studio/src/**/*.test.ts", "apps/studio/src/**/*.test.tsx"],
	},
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
				find: "cloudflare:workers",
				replacement: new URL("./src/test/cloudflare-workers.stub.ts", import.meta.url).pathname,
			},
			{
				find: /^@sketchi\/icon-catalog$/,
				replacement: new URL("../../packages/icons/catalog/src/index.ts", import.meta.url).pathname,
			},
			{
				find: /^@sketchi\/icon-catalog\/catalog$/,
				replacement: new URL("../../packages/icons/catalog/src/catalog.ts", import.meta.url)
					.pathname,
			},
			{
				find: /^@sketchi\/icon-catalog\/look-alikes$/,
				replacement: new URL("../../packages/icons/catalog/src/look-alikes.ts", import.meta.url)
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
				find: "@sketchi/drawing/excalidraw",
				replacement: new URL("../../packages/drawing/src/excalidraw/index.ts", import.meta.url)
					.pathname,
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
