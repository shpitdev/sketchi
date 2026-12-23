import type { CanvasSpec } from "@sketchi/drawing";
import { validateExcalidrawScene } from "@sketchi/drawing/excalidraw";
import { describe, expect, it } from "vitest";

import {
	createConnector,
	createNode,
	deleteElements,
	elementById,
	moveElements,
	renameElement,
	resizeNode,
} from "../src/drawing/canvas-edits";
import {
	excalidrawClipboard,
	excalidrawFileText,
	excalidrawScene,
} from "../src/drawing/excalidraw-export";
import { groupOf, selectable } from "../src/drawing/hit-test";
import { SAMPLE_FAMILIES, sampleCanvas } from "../src/samples/sample-diagrams";

interface Pasted {
	readonly boundElements: readonly { readonly id: string }[] | null;
	readonly containerId?: string | null;
	readonly endBinding?: { readonly elementId: string } | null;
	readonly fileId?: string | null;
	readonly frameId?: string | null;
	readonly id: string;
	readonly startBinding?: { readonly elementId: string } | null;
	readonly type: string;
}

const pasted = (text: string) =>
	JSON.parse(text) as { elements: readonly Pasted[]; files: Record<string, unknown>; type: string };

const shapesOf = (canvas: CanvasSpec) => canvas.elements.filter(({ type }) => type === "node");

function missingReferences({ elements, files }: ReturnType<typeof pasted>): string[] {
	const ids = new Set(elements.map(({ id }) => id));
	return elements.flatMap((element) => [
		...[
			element.containerId,
			element.frameId,
			element.startBinding?.elementId,
			element.endBinding?.elementId,
			...(element.boundElements ?? []).map(({ id }) => id),
		].filter((id): id is string => typeof id === "string" && !ids.has(id)),
		...(element.fileId && !files[element.fileId] ? [element.fileId] : []),
	]);
}

/** Every kind of edit, one after another, with a new connected shape clear of the drawing. */
function edited(canvas: CanvasSpec): CanvasSpec {
	const first = shapesOf(canvas)[0]!;
	const moved = moveElements(canvas, new Set(groupOf(canvas, first.id)), { x: -24, y: -16 });
	const resized = resizeNode(moved, first.id, { x: -1, y: -1 }, { x: -20, y: -12 }, false);
	const renamed = renameElement(resized, first.id, "Renamed in the editor");
	const created = createNode(renamed, "diamond", { x: -900, y: -600, width: 184, height: 96 });
	const connected = createConnector(created.canvas, first.id, created.id)!;
	const last = shapesOf(canvas).at(-1)!;
	return last.id === first.id
		? connected.canvas
		: deleteElements(connected.canvas, new Set([last.id]));
}

const BINDING_FAULTS = /binding|bound|endpoint|label|container/u;

describe.each(SAMPLE_FAMILIES.flatMap(({ diagrams }) => diagrams.map(({ id }) => id)))(
	"%s, edited",
	(sampleId) => {
		const canvas = edited(sampleCanvas(sampleId));

		it("exports an Excalidraw file whose bindings and labels hold", () => {
			const { issues } = validateExcalidrawScene(excalidrawScene(canvas));
			expect(issues.filter(({ code }) => BINDING_FAULTS.test(code))).toEqual([]);
			expect(JSON.parse(excalidrawFileText(canvas))).toMatchObject({
				type: "excalidraw",
				version: 2,
			});
		});

		it("copies everything or a part with nothing left pointing outside the copy", () => {
			const whole = pasted(excalidrawClipboard(canvas, new Set()).text);
			expect(whole.type).toBe("excalidraw/clipboard");
			expect(whole.elements).toHaveLength(excalidrawScene(canvas).elements.length);
			expect(missingReferences(whole)).toEqual([]);
			for (const { id } of selectable(canvas)) {
				const part = pasted(excalidrawClipboard(canvas, new Set([id])).text);
				expect(part.elements.length).toBeGreaterThan(0);
				expect(missingReferences(part)).toEqual([]);
			}
		});
	},
);

it("carries a logo's image with the shape it belongs to", () => {
	const canvas = sampleCanvas("deploy-pipeline-logos");
	const logoShape = canvas.elements.find((element) => element.type === "node" && element.icon)!;
	const { elements, files } = pasted(excalidrawClipboard(canvas, new Set([logoShape.id])).text);
	expect(elementById(canvas, logoShape.id)).toBeDefined();
	expect(elements.map(({ type }) => type)).toContain("image");
	expect(Object.keys(files)).toHaveLength(1);
});
