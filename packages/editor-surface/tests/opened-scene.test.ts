import { pharmaBatchDispositionFlowchart } from "@sketchi/diagrams/families/flowchart/fixtures";
import { parseCanonicalDiagram, renderDiagram } from "@sketchi/diagrams/family-registry";
import { convertSceneToExcalidraw } from "@sketchi/drawing/excalidraw";
import { Result } from "effect";
import { describe, expect, it } from "vitest";

import { nativeLabelCenter } from "../src/scene/native-arrow-labels";
import { isUnsafeLink, openedScene, readDrawing } from "../src/scene/opened-scene";
import { clipboardDrawing, excalidrawFileText, savedScene } from "../src/scene/scene-clipboard";
import { deleteElements, moveElements, moveLabel, renameElement } from "../src/scene/scene-edits";
import {
	boxOf,
	type DrawingScene,
	elementById,
	isArrow,
	labelOf,
	middleOfBox,
	routeOf,
} from "../src/scene/scene-elements";
import { insertFragment } from "../src/scene/scene-insert";

const base = {
	angle: 0,
	backgroundColor: "#ffec99",
	boundElements: null,
	fillStyle: "cross-hatch",
	frameId: null,
	groupIds: [],
	index: "a1",
	isDeleted: false,
	link: null,
	locked: false,
	opacity: 70,
	roughness: 2,
	roundness: { type: 3 },
	seed: 411,
	strokeColor: "#1971c2",
	strokeStyle: "dotted",
	strokeWidth: 4,
	updated: 1_765_000_000_000,
	version: 88,
	versionNonce: 5,
};
const PIXEL = "data:image/png;base64,iVBORw0KGgo=";

/** Shapes as Excalidraw 0.18 writes them, with the newer binding form and fields nobody here knows. */
const native = {
	type: "excalidraw",
	version: 2,
	source: "https://excalidraw.com",
	appState: { gridSize: 20, gridModeEnabled: true, viewBackgroundColor: "#f8f9fa" },
	files: {
		used: { id: "used", mimeType: "image/png", dataURL: PIXEL, created: 7, extra: "kept" },
		spare: { id: "spare", mimeType: "image/png", dataURL: PIXEL, created: 8 },
	},
	elements: [
		{
			...base,
			id: "box",
			type: "rectangle",
			x: 0,
			y: 0,
			width: 120,
			height: 60,
			link: "https://example.org/a?b=1#c",
			customData: { plugin: { nested: [1, { deep: true }] } },
			boundElements: [
				{ id: "words", type: "text" },
				{ id: "old", type: "arrow" },
				{ id: "new", type: "arrow" },
			],
		},
		{
			...base,
			id: "words",
			type: "text",
			x: 40,
			y: 18,
			width: 40,
			height: 25,
			containerId: "box",
			text: "Start",
			originalText: "Start",
			fontSize: 20,
			fontFamily: 6,
			lineHeight: 1.25,
			textAlign: "center",
			verticalAlign: "middle",
			autoResize: true,
		},
		{ ...base, id: "far", type: "ellipse", x: 300, y: 0, width: 100, height: 60, futureField: 9 },
		{
			...base,
			id: "old",
			type: "arrow",
			roundness: { type: 2 },
			x: 121,
			y: 30,
			width: 178,
			height: 0,
			points: [
				[0, 0],
				[178, 0],
			],
			startBinding: { elementId: "box", focus: 0, gap: 1, unknown: "kept" },
			endBinding: { elementId: "far", focus: 0, gap: 1 },
			startArrowhead: null,
			endArrowhead: "crowfoot_many",
			elbowed: false,
		},
		{
			...base,
			id: "new",
			type: "arrow",
			roundness: null,
			x: 60,
			y: 66,
			width: 0,
			height: 200,
			points: [
				[0, 0],
				[0, 200],
			],
			startBinding: { elementId: "box", fixedPoint: [0.5001, 0.5001], mode: "orbit" },
			endBinding: null,
			startArrowhead: null,
			endArrowhead: "arrow",
			elbowed: false,
		},
		{
			...base,
			id: "ink",
			type: "freedraw",
			x: 500,
			y: 10,
			width: 9,
			height: 9,
			points: [
				[0, 0],
				[4, 5],
				[9, 9],
			],
			pressures: [0.2, 0.5, 0.1],
			simulatePressure: false,
		},
		{
			...base,
			id: "photo",
			type: "image",
			x: 0,
			y: 300,
			width: 90,
			height: 40,
			fileId: "used",
			scale: [-1, 1],
			crop: { x: 1, y: 2, width: 3, height: 4, naturalWidth: 9, naturalHeight: 9 },
		},
		{ ...base, id: "hologram", type: "hologram", x: 700, y: 0, width: 5, height: 5, beam: [1, 2] },
	],
};

const opened = () => readDrawing(JSON.stringify(native))!;
const raw = (id: string) => native.elements.find((element) => element.id === id)!;

it("opens a native drawing with every element, file and setting as it was", () => {
	const { problems, scene } = opened();
	expect(scene).toEqual({
		appState: native.appState,
		elements: native.elements,
		files: native.files,
	});
	expect(problems).toEqual({ missingImages: 0, unreadable: 0, unsafe: 0, unsupported: 1 });
	const again = openedScene(scene).scene;
	for (const [index, element] of again.elements.entries())
		expect(element).toBe(scene.elements[index]);
});

it("changes only what an edit is about", () => {
	const { scene } = opened();
	const moved = moveElements(scene, new Set(["box"]), { x: 10, y: 40 });
	for (const id of ["far", "ink", "photo", "hologram"])
		expect(elementById(moved, id)).toBe(elementById(scene, id));
	const { version, versionNonce, ...box } = elementById(moved, "box")!;
	const { version: _version, versionNonce: _nonce, ...before } = raw("box");
	expect(box).toEqual({ ...before, x: 10, y: 40 });
	expect([version, typeof versionNonce]).toEqual([89, "number"]);
	const old = elementById(moved, "old")!;
	expect(old).toMatchObject({
		endArrowhead: "crowfoot_many",
		roundness: { type: 2 },
		startBinding: { elementId: "box", focus: 0, gap: 1, unknown: "kept" },
	});
	expect(routeOf(old)).toHaveLength(2);
	const fresh = elementById(moved, "new")!;
	expect(fresh["startBinding"]).toEqual(Reflect.get(raw("new"), "startBinding"));
	const [start, end] = routeOf(fresh);
	expect(end).toEqual({ x: 60, y: 266 });
	expect(start!.y).toBeCloseTo(106, 0);

	const renamed = renameElement(moved, "box", "Begin");
	expect(elementById(renamed, "words")).toMatchObject({ fontFamily: 6, text: "Begin" });
	expect(elementById(renamed, "box")).toMatchObject({
		customData: Reflect.get(raw("box"), "customData"),
	});
});

it("drops an image only once its last use is deleted here", () => {
	const { scene } = opened();
	expect(savedScene(scene, scene)).toBe(scene);
	const left = deleteElements(scene, new Set(["photo"]));
	expect(Object.keys(savedScene(left, scene).files)).toEqual(["spare"]);
});

it("pastes into a drawing that already uses the same ids and image names", () => {
	const { scene } = opened();
	const other: DrawingScene = {
		...scene,
		files: { used: { id: "used", mimeType: "image/gif", dataURL: "data:image/gif;base64,R0k=" } },
	};
	const copy = readDrawing(clipboardDrawing(scene, new Set()).text)!.scene;
	const { ids, scene: joined } = insertFragment(other, copy, { x: 0, y: 500 }, undefined, false);
	expect(joined.elements.slice(0, other.elements.length)).toEqual(other.elements);
	expect(ids).toHaveLength(native.elements.length - 1);
	expect(joined.files["used"]).toEqual(other.files["used"]);
	const photo = elementById(joined, "photo-2")!;
	expect(joined.files[String(photo["fileId"])]).toMatchObject({ dataURL: PIXEL, extra: "kept" });
	expect(elementById(joined, "words-2")).toMatchObject({ containerId: "box-2" });
	expect(elementById(joined, "old-2")).toMatchObject({
		endBinding: { elementId: "far-2" },
		startBinding: { elementId: "box-2", unknown: "kept" },
	});
	expect(elementById(joined, "hologram-2")).toMatchObject({ beam: [1, 2] });
});

describe("a decision's branch labels", () => {
	const scene: DrawingScene = parseCanonicalDiagram(pharmaBatchDispositionFlowchart).pipe(
		Result.flatMap(renderDiagram),
		Result.map(convertSceneToExcalidraw),
		Result.getOrThrow,
	);
	const decision = scene.elements.find(({ type }) => type === "diamond")!;
	const branches = scene.elements.filter(
		(element) => isArrow(element) && labelOf(scene, element.id) !== undefined,
	);
	const { text } = clipboardDrawing(scene, new Set());
	const idOf = (id: string) => `native${scene.elements.findIndex((one) => one.id === id)}`;
	/** What Excalidraw keeps of the paste: everything under new ids. */
	const pasted = (): DrawingScene => {
		let renamed = text;
		for (const { id } of scene.elements)
			renamed = renamed.replaceAll(JSON.stringify(id), JSON.stringify(idOf(id)));
		return { appState: {}, ...JSON.parse(renamed) };
	};
	const gapToArrow = (drawing: DrawingScene, arrowId: string) => {
		const [arrow, label] = [elementById(drawing, arrowId)!, labelOf(drawing, arrowId)!];
		const [middle, onArrow] = [middleOfBox(boxOf(label)), nativeLabelCenter(arrow, label)];
		return Math.hypot(middle.x - onArrow.x, middle.y - onArrow.y);
	};

	it("come back beside their arrows, with nothing left bound, in another Sketchi editor", () => {
		const read = readDrawing(text)!.scene;
		expect(branches.length).toBeGreaterThan(1);
		for (const { id } of branches) {
			expect(elementById(read, id)).toEqual(elementById(scene, id));
			expect(labelOf(read, id)).toEqual(labelOf(scene, id));
		}
	});

	it("stay on their arrows through Excalidraw, which renames ids and moves only arrows", () => {
		const before = pasted();
		const dragged = moveElements(before, new Set([idOf(decision.id)]), { x: 260, y: -20 });
		const written = dragged.elements.map((one) =>
			"labelPosition" in one ? elementById(before, one.id)! : one,
		);
		const read = readDrawing(JSON.stringify({ type: "excalidraw/clipboard", elements: written }))!;
		const draggedAgain = moveElements(read.scene, new Set([idOf(decision.id)]), { x: -500, y: 40 });
		for (const id of branches.map((arrow) => idOf(arrow.id)))
			for (const drawing of [read.scene, draggedAgain]) {
				expect(routeOf(elementById(drawing, id)!)).not.toEqual(routeOf(elementById(before, id)!));
				expect(gapToArrow(drawing, id)).toBeLessThan(1);
			}
	});

	it("come back exactly as saved from a file Sketchi wrote", () => {
		const read = readDrawing(excalidrawFileText(scene))!.scene;
		expect(read.elements).toEqual(scene.elements);
	});

	it("stay on their arrows in what Excalidraw saved or copied from a file, which keeps ids", () => {
		const file = JSON.parse(excalidrawFileText(scene));
		const dragged = moveElements(file, new Set([decision.id]), { x: 260, y: -20 });
		const elements = dragged.elements.map((one) =>
			"labelPosition" in one ? elementById(file, one.id)! : one,
		);
		for (const written of [
			{ ...file, elements, source: "https://excalidraw.com" },
			{ type: "excalidraw/clipboard", elements, files: {} },
		]) {
			const read = readDrawing(JSON.stringify(written))!;
			for (const { id } of branches) {
				expect(labelOf(read.scene, id)!["containerId"]).toBe(id);
				expect(gapToArrow(read.scene, id)).toBeLessThan(1);
			}
		}
	});

	it("reopen where they were dragged once Excalidraw has bound them", () => {
		const native = readDrawing(
			JSON.stringify({ type: "excalidraw", elements: pasted().elements }),
		)!;
		for (const id of branches.map((arrow) => idOf(arrow.id))) {
			const label = labelOf(native.scene, id)!;
			const dragged = moveLabel(native.scene, label.id, { x: 0, y: 60 });
			const kept = labelOf(dragged, id)!;
			expect(kept["labelPosition"]).not.toBe(label["labelPosition"]);
			expect(gapToArrow(dragged, id)).toBeLessThan(0.001);
			expect(labelOf(readDrawing(excalidrawFileText(dragged))!.scene, id)).toEqual(kept);
			expect(labelOf(openedScene(dragged).scene, id)).toEqual(kept);
		}
	});
});

it("refuses what could run code or fetch from elsewhere, and says so", () => {
	const unsafe = [
		"javascript:alert(1)",
		" JaVa\tScript:alert(1)",
		"&#106;avascript&colon;alert(1)",
		"%6Aavascript:alert(1)",
		"data:text/html,<script>1</script>",
		"vbscript:x",
	];
	for (const link of unsafe) expect([link, isUnsafeLink(link)]).toEqual([link, true]);
	for (const link of ["https://a.b/?q=javascript:1", "mailto:a@b.c", "/docs#data", "obsidian://x"])
		expect([link, isUnsafeLink(link)]).toEqual([link, false]);

	const { problems, scene } = openedScene({
		elements: [
			{ ...raw("box"), link: "javascript:alert(1)" },
			{ ...raw("far"), backgroundColor: "url(https://example.org/x)" },
			raw("photo"),
			{ ...raw("photo"), fileId: "script" },
			{ nothing: true },
			null,
		],
		files: { script: { id: "script", dataURL: "data:text/html,<script>1</script>" } },
	});
	expect(problems).toEqual({ missingImages: 2, unreadable: 2, unsafe: 2, unsupported: 0 });
	expect(scene.files).toEqual({});
	expect(scene.elements.map(({ id }) => id)).toEqual(["box", "far", "photo", "photo-2"]);
	expect(scene.elements[0]).toMatchObject({
		customData: Reflect.get(raw("box"), "customData"),
		link: null,
	});
});

it("fills in what a drawing from an old Excalidraw lacks", () => {
	const { scene } = readDrawing(
		JSON.stringify({
			type: "excalidraw",
			elements: [
				{ id: "a", type: "rectangle", x: 1, y: 2, width: 3, height: 4, strokeSharpness: "round" },
				{
					id: "b",
					type: "draw",
					x: 0,
					y: 0,
					width: 5,
					height: 5,
					points: [
						[0, 0],
						[5, 5],
					],
				},
				{
					id: "c",
					type: "text",
					x: 0,
					y: 0,
					width: 9,
					height: 25,
					text: "Hi",
					font: "20px Virgil",
				},
				{ id: "d", type: "arrow", x: 0, y: 0, width: 30, height: 10 },
			],
		}),
	)!;
	expect(scene.elements).toMatchObject([
		{ opacity: 100, roundness: { type: 1 }, strokeStyle: "solid" },
		{
			points: [
				[0, 0],
				[5, 5],
			],
			type: "line",
		},
		{ fontFamily: 1, fontSize: 20, originalText: "Hi", text: "Hi" },
		{
			endArrowhead: "arrow",
			points: [
				[0, 0],
				[30, 10],
			],
		},
	]);
});
