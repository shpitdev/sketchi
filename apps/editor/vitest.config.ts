import { defineConfig } from "vitest/config";

const packages = new URL("../../packages/", import.meta.url).pathname;

export default defineConfig({
	resolve: {
		alias: [
			{ find: "@sketchi/diagrams", replacement: `${packages}diagrams/src` },
			{
				find: "@sketchi/drawing/excalidraw",
				replacement: `${packages}drawing/src/excalidraw/index.ts`,
			},
		],
	},
	test: {
		environment: "node",
		include: ["apps/editor/tests/**/*.test.ts"],
	},
});
