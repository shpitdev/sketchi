import { chartFixture } from "@sketchi/diagrams/families/chart/sample-chart";
import { classFixture } from "@sketchi/diagrams/families/class/document/sample-class-diagram";
import { erFixture } from "@sketchi/diagrams/families/er/sample-er";
import {
	deployPipelineLogoFlowchart,
	pharmaBatchDispositionFlowchart,
} from "@sketchi/diagrams/families/flowchart/fixtures";
import { ganttFixture } from "@sketchi/diagrams/families/gantt/sample-gantt";
import { journeyFixture } from "@sketchi/diagrams/families/journey/sample-journey";
import { mindmapFixture } from "@sketchi/diagrams/families/mindmap/sample-mindmap";
import { orgChartFixture } from "@sketchi/diagrams/families/org-chart/sample-org-chart";
import { quadrantFixture } from "@sketchi/diagrams/families/quadrant/sample-quadrant";
import { sankeyFixture } from "@sketchi/diagrams/families/sankey/sample-sankey";
import { sequenceFixture } from "@sketchi/diagrams/families/sequence/sample-sequence";
import { stateMachineFixture } from "@sketchi/diagrams/families/state-machine/sample-state-machine";
import { timelineFixture } from "@sketchi/diagrams/families/timeline/sample-timeline";
import { vennFixture } from "@sketchi/diagrams/families/venn/sample-venn";
import { wireframeFixture } from "@sketchi/diagrams/families/wireframe/document/sample-wireframe";
import {
	type CanonicalDiagram,
	parseCanonicalDiagram,
	renderDiagram,
} from "@sketchi/diagrams/family-registry";
import { embedCanvasIcons } from "@sketchi/drawing";
import { convertSceneToExcalidraw, validateExcalidrawScene } from "@sketchi/drawing/excalidraw";
import { Result } from "effect";
import { describe, expect, it } from "vitest";

import { groupOf, selectable } from "../src/scene/hit-test";
import { clipboardDrawing } from "../src/scene/scene-clipboard";
import {
	createConnector,
	createShape,
	deletedWith,
	deleteElements,
	editableText,
	moveElements,
	renameElement,
	resizeElement,
} from "../src/scene/scene-edits";
import {
	type DrawingScene,
	elementById,
	isArrow,
	isContainer,
	isFrame,
	labelOf,
} from "../src/scene/scene-elements";
import { fragmentOf, insertFragment } from "../src/scene/scene-insert";

const LOGO = {
	name: "Logo",
	svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0h8v8H0z"/></svg>',
};

const drawn = (diagram: CanonicalDiagram): DrawingScene =>
	parseCanonicalDiagram(diagram).pipe(
		Result.flatMap(renderDiagram),
		Result.map((canvas) => convertSceneToExcalidraw(embedCanvasIcons(canvas, () => LOGO).scene)),
		Result.getOrThrow,
	);

const shapesOf = ({ elements }: DrawingScene) => elements.filter(isContainer);

const FAULTS = /binding|bound|endpoint|label|container/u;
const faultsOf = (scene: DrawingScene) =>
	validateExcalidrawScene(scene).issues.filter(({ code }) => FAULTS.test(code));

function missingReferences({ elements, files }: DrawingScene): unknown[] {
	const ids = new Set(elements.map(({ id }) => id));
	const reference = (value: unknown, key: string): unknown[] =>
		typeof value === "object" && value !== null ? [Reflect.get(value, key)] : [];
	return elements.flatMap((element) => {
		const { boundElements, containerId, endBinding, fileId, frameId, startBinding } = element;
		return [
			...[
				containerId,
				frameId,
				...reference(startBinding, "elementId"),
				...reference(endBinding, "elementId"),
				...(Array.isArray(boundElements) ? boundElements : []).flatMap((bound) =>
					reference(bound, "id"),
				),
			].filter((id) => typeof id === "string" && !ids.has(id)),
			...(typeof fileId === "string" && !files[fileId] ? [fileId] : []),
		];
	});
}

/** Every kind of edit, one after another, with a new connected shape clear of the drawing. */
function edited(scene: DrawingScene): DrawingScene {
	const first = shapesOf(scene)[0]!;
	const moved = moveElements(scene, new Set(groupOf(scene, first.id)), { x: -24, y: -16 });
	const resized = resizeElement(moved, first.id, { x: -1, y: -1 }, { x: -20, y: -12 }, false);
	const renamed = renameElement(resized, first.id, "Renamed in the editor");
	const created = createShape(renamed, "diamond", { x: -900, y: -600, width: 184, height: 96 });
	const connected = createConnector(created.scene, first.id, created.id)!;
	const last = shapesOf(scene).at(-1)!;
	return last.id === first.id
		? connected.scene
		: deleteElements(connected.scene, new Set([last.id]));
}

describe.each(
	[
		pharmaBatchDispositionFlowchart,
		deployPipelineLogoFlowchart,
		mindmapFixture,
		sequenceFixture,
		timelineFixture,
		chartFixture,
		stateMachineFixture,
		ganttFixture,
		erFixture,
		classFixture,
		orgChartFixture,
		vennFixture,
		journeyFixture,
		sankeyFixture,
		wireframeFixture,
		quadrantFixture,
	].map((diagram) => [diagram.id, diagram] as const),
)("%s", (_id, diagram) => {
	const original = drawn(diagram);
	const scene = edited(original);

	it("keeps every binding and label sound through each kind of edit", () => {
		const before = new Set(faultsOf(original).map(({ message }) => message));
		expect(faultsOf(scene).filter(({ message }) => !before.has(message))).toEqual([]);
	});

	it("copies everything or a part with nothing left pointing outside the copy", () => {
		const copied = (selection: ReadonlySet<string>): DrawingScene =>
			JSON.parse(clipboardDrawing(scene, selection).text);
		const whole = copied(new Set());
		expect(whole.elements).toHaveLength(scene.elements.length);
		expect(missingReferences(whole)).toEqual([]);
		for (const { id } of selectable(scene)) {
			const part = copied(new Set([id]));
			expect(part.elements.map((element) => element.id)).toContain(id);
			expect(missingReferences(part)).toEqual([]);
		}
	});
});

const LONG_WORD = "https://example.org/a-path-here/another-item/123456";

it.each([LONG_WORD, `Read this first:\n${LONG_WORD}\n\nthen sign`])(
	"keeps the words and typed line breaks of %j through resizing and editing",
	(words) => {
		const original = drawn(pharmaBatchDispositionFlowchart);
		const { id } = shapesOf(original)[0]!;
		let scene = renameElement(original, id, words);
		expect(labelOf(scene, id)?.["text"]).not.toBe(words);
		for (const x of [90, -140, 300, -300]) {
			scene = resizeElement(scene, id, { x: 1, y: 0 }, { x, y: 0 }, false);
			expect(editableText(scene, id)).toBe(words);
		}
		scene = renameElement(scene, id, `${words}/end`);
		expect(labelOf(scene, id)?.["originalText"]).toBe(`${words}/end`);
	},
);

it("deletes a frame together with a connector drawn between its shapes", () => {
	const original = drawn(wireframeFixture);
	const frame = original.elements.find(isFrame)!;
	const [from, to] = shapesOf(original);
	const outside = createShape(original, "rectangle", { x: 900, y: 0, width: 184, height: 72 });
	const connected = createConnector(outside.scene, from!.id, to!.id)!;
	const left = deleteElements(connected.scene, new Set([frame.id]));
	expect(left.elements.map(({ id }) => id)).toEqual([outside.id, labelOf(left, outside.id)!.id]);
});

describe("cutting part of a drawing and pasting it back", () => {
	const scene = drawn(pharmaBatchDispositionFlowchart);
	const parts = scene.elements.filter((element) => isArrow(element) || isContainer(element));

	it.each(parts.map(({ id }) => id))("loses nothing with %s", (id) => {
		const gone = deletedWith(scene, new Set([id]));
		const left = deleteElements(scene, new Set([id]));
		const back = insertFragment(left, fragmentOf(scene, gone), { x: 24, y: 24 }, scene);
		const idsOf = ({ elements }: DrawingScene) => elements.map((element) => element.id).toSorted();
		expect(idsOf(back.scene)).toEqual(idsOf(scene));
		expect(elementById(back.scene, id)).toBeDefined();
		expect(faultsOf(back.scene)).toEqual([]);
	});
});

const element = (id: string, fields: Record<string, unknown> = {}) => ({
	id,
	type: "rectangle",
	x: 0,
	y: 0,
	width: 40,
	height: 40,
	...fields,
});
const sceneOf = (...elements: DrawingScene["elements"]): DrawingScene => ({
	appState: {},
	elements,
	files: {},
});

it("leaves locked elements where they are when their group, frame or shape is edited", () => {
	const scene = sceneOf(
		element("frame", { type: "frame", width: 400, height: 400 }),
		element("free", { frameId: "frame", groupIds: ["group"] }),
		element("locked", { frameId: "frame", groupIds: ["group"], locked: true }),
		element("words", { type: "text", containerId: "locked", frameId: "frame", text: "Keep" }),
		element("arrow", {
			type: "arrow",
			locked: true,
			points: [
				[40, 20],
				[90, 20],
			],
			startBinding: { elementId: "free", focus: 0, gap: 0 },
		}),
	);
	const kept = ({ elements }: DrawingScene) => elements.map(({ id }) => id);
	expect(groupOf(scene, "free")).toEqual(["free"]);
	for (const id of ["frame", "free"]) {
		const left = deleteElements(scene, new Set([id]));
		expect(kept(left)).toEqual(expect.arrayContaining(["locked", "words", "arrow"]));
		expect(missingReferences(left)).toEqual([]);
	}
	const moved = moveElements(scene, new Set(["frame"]), { x: 900, y: 0 });
	expect(elementById(moved, "free")).toMatchObject({ x: 900 });
	expect(elementById(moved, "locked")).toBe(elementById(scene, "locked"));
	expect(elementById(moved, "words")).toBe(elementById(scene, "words"));
});

it.each([true, false])(
	"keeps indentation when a later line changes, autoResize %s",
	(autoResize) => {
		const code = "    if (ready && approved && signed && released) {\n        start();\n    }";
		const typed = code.replace("start", "stop");
		const text = element("code", {
			type: "text",
			autoResize,
			fontFamily: 3,
			fontSize: 16,
			originalText: code,
			text: code,
			width: 200,
		});
		const edited = elementById(renameElement(sceneOf(text), "code", typed), "code")!;
		expect(edited["originalText"]).toBe(typed);
		expect(edited["text"]).toMatch(/^ {4}if [^]*\n {8}stop\(\);\n {4}\}$/u);
	},
);
