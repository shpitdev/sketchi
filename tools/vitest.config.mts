import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		name: "tools",
		environment: "node",
		include: ["tools/tests/**/*.test.ts", "tools/oxlint/tests/**/*.test.ts"],
		// Hang guard, not a speed budget: the heavy deterministic suites here run several
		// times slower on loaded CI runners, and only a real hang should fail them.
		testTimeout: 60_000,
	},
});
