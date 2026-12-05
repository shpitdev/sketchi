import {
	loadLibraryFromBlob,
	restoreElements,
	serializeLibraryAsJSON,
} from "@excalidraw/excalidraw";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { convertSvgToExcalidraw, parseSvg, serializeExcalidrawLibrary } from "..";

const counterName = "ai-model-providers/ai21labsai.svg";
const counterSource = readFileSync(
	resolve(process.cwd(), "packages/icons/catalog/svg", counterName),
	"utf8",
);

function mustParse(source: string, sourceName = "inline.svg") {
	const result = parseSvg(source, { sourceName });
	if (!result.ok) {
		throw new Error(JSON.stringify(result.diagnostics));
	}
	return result.document;
}

// Hang guard for real Excalidraw loading, not a speed budget.
describe("real Excalidraw renderer oracle", { timeout: 60_000 }, () => {
	const counterDocument = mustParse(counterSource, counterName);

	it("loads deterministic library output and restores native editable elements", async () => {
		const converted = convertSvgToExcalidraw(counterDocument, {
			fillStyle: "solid",
			roughness: 1,
		});
		expect(converted.ok).toBe(true);
		if (!converted.ok) {
			return;
		}
		const serialized = serializeExcalidrawLibrary([
			{
				elements: converted.elements,
				id: `svg:${converted.sourceHash}`,
				name: "AI21",
			},
		]);
		const loaded = await loadLibraryFromBlob(
			new Blob([serialized], { type: "application/vnd.excalidrawlib+json" }),
		);
		const restored = restoreElements(loaded[0]?.elements ?? [], null, {
			refreshDimensions: false,
			repairBindings: false,
		});

		expect(loaded).toHaveLength(1);
		expect(loaded[0]).toMatchObject({
			id: `svg:${converted.sourceHash}`,
			name: "AI21",
			created: 1,
			status: "published",
		});
		expect(restored).toHaveLength(converted.elements.length);
		expect(restored.every((element) => element.type === "line")).toBe(true);
		expect(restored.some((element) => element.type === "image")).toBe(false);
		expect(JSON.parse(serializeLibraryAsJSON(loaded))).toMatchObject({
			type: "excalidrawlib",
			version: 2,
			libraryItems: [{ id: `svg:${converted.sourceHash}` }],
		});
	});
});
