import { defineConfig } from "vitest/config";

export default defineConfig({
	resolve: {
		alias: {
			"@sketchi/cloudflare": new URL(
				"../../packages/cloudflare/src/",
				import.meta.url,
			).pathname.slice(0, -1),
		},
	},
	test: {
		environment: "node",
		globals: true,
		include: ["apps/icons/tests/**/*.test.ts"],
	},
});
