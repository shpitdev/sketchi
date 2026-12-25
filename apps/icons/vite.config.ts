import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

import { pageTemplatePlugin } from "../../tools/build-config/page-template";
import { viteCacheDir, workerVitePlugin } from "../../tools/build-config/worker-vite";

export default defineConfig({
	root: new URL(".", import.meta.url).pathname,
	cacheDir: viteCacheDir("icons"),
	publicDir: new URL("./public", import.meta.url).pathname,
	plugins: [
		workerVitePlugin("icons"),
		pageTemplatePlugin(new URL("./page.html", import.meta.url).pathname),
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
