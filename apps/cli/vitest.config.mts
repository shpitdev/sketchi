import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { gzipSync } from "node:zlib";
import { defineConfig } from "vitest/config";

const fontsDirectory = new URL("../../packages/drawing/fonts/", import.meta.url);

export default defineConfig(() => ({
	root: import.meta.dirname,
	cacheDir: "../../node_modules/.vite/apps/cli",
	resolve: {
		alias: {
			"@sketchi/diagrams": new URL("../../packages/diagrams/src/", import.meta.url).pathname.slice(
				0,
				-1,
			),
			"@sketchi/drawing/excalidraw": new URL(
				"../../packages/drawing/src/excalidraw/index.ts",
				import.meta.url,
			).pathname,
		},
		conditions: ["development"],
	},
	define: {
		__SKETCHI_FONTS_BASE64__: JSON.stringify(
			Object.fromEntries(
				readdirSync(fontsDirectory, { encoding: "utf8", recursive: true })
					.filter((file) => file.endsWith(".woff2"))
					.map((file) => [file, readFileSync(new URL(file, fontsDirectory)).toString("base64")]),
			),
		),
		__SKETCHI_NODE_LOGOS_GZIP_BASE64__: JSON.stringify(
			gzipSync(
				readFileSync(
					createRequire(import.meta.url).resolve("@sketchi/icon-catalog/node-logo-svgs"),
				),
			).toString("base64"),
		),
		__SKETCHI_RESVG_WASM_BASE64__: JSON.stringify(
			readFileSync(
				new URL("./node_modules/@resvg/resvg-wasm/index_bg.wasm", import.meta.url),
			).toString("base64"),
		),
	},
	test: {
		name: "sketchi-cli",
		watch: false,
		globals: true,
		environment: "node",
		server: { deps: { inline: true as const } },
		include: ["tests/**/*.test.ts"],
		// Hang guard, not a speed budget: the heavy deterministic suites here run several
		// times slower on loaded CI runners, and only a real hang should fail them.
		testTimeout: 60_000,
		// Spawned CLIs inherit this environment, so none can reach the real clipboard on any
		// OS. Clipboard tests inject their own platform, session, and fake tools.
		env: { SKETCHI_CLIPBOARD_COMMAND: "off", WAYLAND_DISPLAY: "", DISPLAY: "" },
		reporters: ["default"],
	},
}));
