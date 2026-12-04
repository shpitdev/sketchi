import { cloudflare } from "@cloudflare/vite-plugin";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

import { excalidrawFonts } from "../../tools/build-config/excalidraw-fonts";
import { localInspectorPort, localViteCacheDir } from "../../tools/build-config/local-dev-ports";
import { workerProjectConfig } from "../../tools/build-config/workers";

const workerProject = workerProjectConfig("editor");
const devPort = 6202;
// Set while Alchemy builds or serves this app (infra/alchemy.run.ts).
const alchemy = process.env["ALCHEMY_CLOUDFLARE_VITE_INJECTED"] === "1";

export default defineConfig({
	root: new URL(".", import.meta.url).pathname,
	server: { host: "127.0.0.1", port: devPort, strictPort: true },
	preview: { strictPort: false },
	build: {
		emptyOutDir: true,
		// Alchemy names Worker modules relative to the app, so its build stays inside the app.
		...(alchemy
			? {}
			: { outDir: new URL(`../../${workerProject.buildOutputPath}`, import.meta.url).pathname }),
	},
	cacheDir: localViteCacheDir("editor"),
	publicDir: new URL("./public", import.meta.url).pathname,
	plugins: [
		excalidrawFonts(),
		// Alchemy injects its own Cloudflare plugin when it builds or serves the app.
		alchemy
			? null
			: cloudflare({
					configPath: new URL("./wrangler.jsonc", import.meta.url).pathname,
					inspectorPort: localInspectorPort(devPort),
					viteEnvironment: {
						name: "ssr",
					},
				}),
		tanstackStart({
			srcDirectory: "src",
		}),
		react(),
	],
	resolve: {
		alias: [
			{
				find: "@sketchi/diagrams",
				replacement: new URL("../../packages/diagrams/src/", import.meta.url).pathname.slice(0, -1),
			},
			{
				find: "@sketchi/editor-surface/styles.css",
				replacement: new URL("../../packages/editor-surface/src/styles.css", import.meta.url)
					.pathname,
			},
			{
				find: "@sketchi/drawing/excalidraw",
				replacement: new URL("../../packages/drawing/src/excalidraw/index.ts", import.meta.url)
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
