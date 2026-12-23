import { validateExcalidrawScene } from "@sketchi/drawing/excalidraw";
import { describe, expect, it } from "vitest";

import {
	createConnector,
	createNode,
	deletedWith,
	deleteElements,
	editableText,
	elementById,
	fragmentOf,
	insertFragment,
	labelOf,
	moveElements,
	renameElement,
	resizeNode,
} from "../src/drawing/canvas-edits";
import type { EditableCanvas } from "../src/drawing/editable-canvas";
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
	readonly originalText?: string;
	readonly startBinding?: { readonly elementId: string } | null;
	readonly type: string;
}

const pasted = (text: string) =>
	JSON.parse(text) as { elements: readonly Pasted[]; files: Record<string, unknown>; type: string };

const shapesOf = (canvas: EditableCanvas) => canvas.elements.filter(({ type }) => type === "node");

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
function edited(canvas: EditableCanvas): EditableCanvas {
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

const FLOW = "pharma-batch-disposition";
const URL_LABEL = "https://example.org/a-path-here/another-item/123456";

it.each([URL_LABEL, `Read this first:\n${URL_LABEL}\n\nthen sign`])(
	"keeps the words and typed line breaks of %j through resizing, editing and export",
	(words) => {
		const canvas = sampleCanvas(FLOW);
		const { id } = shapesOf(canvas)[0]!;
		const exported = (drawing: EditableCanvas) =>
			(JSON.parse(excalidrawFileText(drawing)) as ReturnType<typeof pasted>).elements.find(
				(element) => element.containerId === id,
			)?.originalText;
		let drawing = renameElement(canvas, id, words);
		expect(labelOf(drawing, id)?.text).not.toBe(words);
		for (const x of [90, -140, 300, -300]) {
			drawing = resizeNode(drawing, id, { x: 1, y: 0 }, { x, y: 0 }, false);
			expect(editableText(drawing, id)).toBe(words);
			expect(exported(drawing)).toBe(words);
		}
		const again = renameElement(drawing, id, `${words}/end`);
		expect(exported(again)).toBe(`${words}/end`);
	},
);

it("keeps a table column's line breaks when one of its lines is edited", () => {
	const canvas = sampleCanvas("shop-schema");
	const column = canvas.elements.find(({ id }) => id === "text:customers:fields")!;
	expect(editableText(canvas, column.id)).toBe("id\nemail\nname");
	const renamed = renameElement(canvas, column.id, "id\nemail address\nname");
	expect(elementById(renamed, column.id)).toMatchObject({ text: "id\nemail address\nname" });
});

it("deletes a frame together with a connector drawn between its shapes", () => {
	const canvas = sampleCanvas("mobile-login");
	const frame = canvas.elements.find(({ type }) => type === "frame")!;
	const [from, to] = shapesOf(canvas);
	const outside = createNode(canvas, "rectangle", { x: 900, y: 0, width: 184, height: 72 });
	const connected = createConnector(outside.canvas, from!.id, to!.id)!;
	const left = deleteElements(connected.canvas, new Set([frame.id]));
	expect(left.elements.map(({ id }) => id)).toEqual([outside.id, labelOf(left, outside.id)!.id]);
});

describe("cutting part of a drawing and pasting it back", () => {
	const canvas = sampleCanvas(FLOW);
	const connectors = canvas.elements.filter((element) => element.type === "arrow");
	const shapes = shapesOf(canvas);

	it.each([...connectors, ...shapes].map(({ id }) => id))("loses nothing with %s", (id) => {
		const gone = deletedWith(canvas, new Set([id]));
		const cut = pasted(excalidrawClipboard(canvas, gone).text);
		for (const lost of gone) expect(cut.elements.map((element) => element.id)).toContain(lost);

		const left = deleteElements(canvas, new Set([id]));
		const fragment = fragmentOf(canvas, gone);
		const back = insertFragment(left, fragment, { x: 24, y: 24 }, true);
		expect(back.leftOut).toBe(0);
		expect(back.canvas.elements.map((element) => element.id).toSorted()).toEqual(
			canvas.elements.map((element) => element.id).toSorted(),
		);
		const { issues } = validateExcalidrawScene(excalidrawScene(back.canvas));
		expect(issues.filter(({ code }) => BINDING_FAULTS.test(code))).toEqual([]);
	});

	it("says when a connector's shapes are not in the other drawing", () => {
		const fragment = fragmentOf(canvas, new Set([connectors[0]!.id]));
		const other = sampleCanvas("onboarding-flow");
		expect(insertFragment(other, fragment, { x: 24, y: 24 }, false)).toMatchObject({
			ids: [],
			leftOut: 1,
		});
	});
});
