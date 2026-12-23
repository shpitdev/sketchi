import { defineConfig } from "vitest/config";

const packages = new URL("../", import.meta.url).pathname;

export default defineConfig({
	resolve: {
		alias: [
			{ find: "@sketchi/diagrams", replacement: `${packages}diagrams/src` },
			{
				find: "@sketchi/drawing/excalidraw",
				replacement: `${packages}drawing/src/excalidraw/index.ts`,
			},
			{ find: "@sketchi/drawing/svg", replacement: `${packages}drawing/src/svg/index.ts` },
		],
	},
	test: {
		environment: "node",
		include: ["packages/editor-surface/tests/**/*.test.ts"],
	},
});
