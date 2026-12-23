import { defineConfig } from "vitest/config";

export default defineConfig(() => ({
	root: import.meta.dirname,
	cacheDir: "../../../node_modules/.vite/packages/icons/draw",
	resolve: {
		alias: {
			"@sketchi/cloudflare": new URL("../../cloudflare/src/", import.meta.url).pathname.slice(
				0,
				-1,
			),
			"@sketchi/drawing/excalidraw": new URL(
				"../../drawing/src/excalidraw/index.ts",
				import.meta.url,
			).pathname,
			"@sketchi/observability": new URL("../../observability/src/index.ts", import.meta.url)
				.pathname,
		},
		conditions: ["development"],
	},
	test: {
		name: "icon-draw",
		watch: false,
		globals: true,
		environment: "node",
		server: {
			deps: {
				inline: true as const,
			},
		},
		include: ["tests/**/*.test.ts"],
		reporters: ["default"],
	},
}));
