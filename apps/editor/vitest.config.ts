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
			{ find: "@sketchi/drawing/svg", replacement: `${packages}drawing/src/svg/index.ts` },
			{
				find: "@sketchi/editor-surface/scene-editor",
				replacement: `${packages}editor-surface/src/editor/index.ts`,
			},
		],
	},
	test: {
		environment: "node",
		include: ["apps/editor/tests/**/*.test.ts"],
	},
});
