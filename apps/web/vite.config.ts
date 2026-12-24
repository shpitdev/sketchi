import { defineConfig } from "vite";

import { viteCacheDir, workerVitePlugin } from "../../tools/build-config/worker-vite";

export default defineConfig({
	root: new URL(".", import.meta.url).pathname,
	cacheDir: viteCacheDir("web"),
	publicDir: new URL("./public", import.meta.url).pathname,
	plugins: [workerVitePlugin("web")],
	environments: {
		client: {
			build: {
				rolldownOptions: {
					input: { client: new URL("./src/client.ts", import.meta.url).pathname },
					// The Worker is built first and links to this script by name.
					output: { entryFileNames: "assets/[name].js" },
				},
			},
		},
	},
});
