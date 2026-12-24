import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

import { viteCacheDir, workerVitePlugin } from "../../tools/build-config/worker-vite";
import { pageTemplatePlugin } from "./page-template-plugin";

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
