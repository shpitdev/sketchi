import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const source = (path: string) => new URL(path, import.meta.url).pathname;

export default defineConfig({
	plugins: [react()],
	build: {
		outDir: "packages/editor-surface/dist",
		lib: {
			entry: {
				index: source("src/index.ts"),
				"scene-editor": source("src/editor/index.ts"),
				"scene-image": source("src/scene-image.ts"),
			},
			formats: ["es"],
		},
		rolldownOptions: {
			external: [
				/^(?:effect|react|react-dom)(?:\/|$)/u,
				/^@excalidraw\/excalidraw(?:\/|$)/u,
				/^@sketchi\/(?:diagrams|drawing)(?:\/|$)/u,
			],
		},
	},
});
