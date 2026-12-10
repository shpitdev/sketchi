import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		name: "diagram-generation",
		include: ["packages/diagram-generation/src/**/*.test.ts"],
		testTimeout: 60_000,
	},
});
