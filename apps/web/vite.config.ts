import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

import { excalidrawFonts } from "../../tools/build-config/excalidraw-fonts";
import { viteCacheDir, workerVitePlugin } from "../../tools/build-config/worker-vite";

export default defineConfig({
	root: new URL(".", import.meta.url).pathname,
	cacheDir: viteCacheDir("web"),
	publicDir: new URL("./public", import.meta.url).pathname,
	plugins: [
		// The home diagram's editor draws with Excalidraw's fonts from /fonts/.
		excalidrawFonts(),
		workerVitePlugin("web"),
		tanstackStart({
			srcDirectory: "src",
		}),
		react(),
		tailwindcss(),
	],
	resolve: {
		alias: [
			{
				find: /^@sketchi\/ui\/(.*)$/,
				replacement: `${new URL("../../packages/ui/src/", import.meta.url).pathname}$1`,
			},
		],
	},
});
