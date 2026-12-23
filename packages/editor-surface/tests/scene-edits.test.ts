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
import { selfMessageSequence } from "@sketchi/diagrams/families/sequence/fixtures";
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
import { embedCanvasIcons, segmentsFromPoints } from "@sketchi/drawing";
import { convertSceneToExcalidraw, validateExcalidrawScene } from "@sketchi/drawing/excalidraw";
import { Result } from "effect";
import { describe, expect, it } from "vitest";

import { lineOf, nearestOnRoute, type Route, sharesRun } from "../src/scene/connector-routes";
import { groupOf, selectable } from "../src/scene/hit-test";
import { clipboardDrawing } from "../src/scene/scene-clipboard";
import {
	createConnector,
	createShape,
	deletedWith,
	deleteElements,
	editableText,
	moveElements,
	reframed,
	renameElement,
	resizeElement,
} from "../src/scene/scene-edits";
import {
	bindingOf,
	boxOf,
	type DrawingScene,
	elementById,
	isArrow,
	isContainer,
	isFrame,
	labelOf,
	middleOfBox,
	rendererRoleOf,
	routeOf,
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

const isSquare = (route: Route) => segmentsFromPoints(route).length === route.length - 1;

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

	it("keeps square connectors square through small drags and back", () => {
		const slanted = (after: DrawingScene) =>
			original.elements.filter(
				(arrow) =>
					isArrow(arrow) &&
					isSquare(routeOf(arrow)) &&
					!isSquare(routeOf(elementById(after, arrow.id)!)),
			);
		for (const { id } of shapesOf(original)) {
			const ids = new Set(groupOf(original, id));
			const moved = moveElements(original, ids, { x: 3, y: 2 });
			expect(slanted(moved)).toEqual([]);
			expect(slanted(moveElements(moved, ids, { x: -3, y: -2 }))).toEqual([]);
		}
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

it("keeps branches and their labels apart when their decision is dragged past both targets", () => {
	const original = drawn(pharmaBatchDispositionFlowchart);
	const moved = moveElements(original, new Set(["node:passes-specs"]), { x: 400, y: 0 });
	const branches = moved.elements.filter(
		(arrow) => isArrow(arrow) && bindingOf(arrow, "start")?.elementId === "node:passes-specs",
	);
	expect(branches).toHaveLength(3);
	for (const [index, branch] of branches.entries())
		for (const other of branches.slice(index + 1)) {
			expect(sharesRun(lineOf(routeOf(branch)), lineOf(routeOf(other)))).toBe(false);
			const [a, b] = [boxOf(labelOf(moved, branch.id)!), boxOf(labelOf(moved, other.id)!)];
			const isApart =
				Math.abs(a.x + a.width / 2 - b.x - b.width / 2) >= (a.width + b.width) / 2 ||
				Math.abs(a.y + a.height / 2 - b.y - b.height / 2) >= (a.height + b.height) / 2;
			expect(isApart).toBe(true);
		}
});

describe.each([
	["messages", sequenceFixture],
	["self-calls", selfMessageSequence],
] as const)("dragging a sequence diagram's bars, with %s", (_what, diagram) => {
	const original = drawn(diagram);
	const messages = original.elements.filter(isArrow);
	const bars = original.elements.filter(
		(element) => rendererRoleOf(element) === "sequence-activation",
	);
	const placesOf = (scene: DrawingScene) =>
		scene.elements.map((element) =>
			isArrow(element) ? routeOf(element) : [{ x: boxOf(element).x, y: boxOf(element).y }],
		);
	const joinedAt = (scene: DrawingScene, shapeId: string) =>
		messages.flatMap(({ id }) => {
			const arrow = elementById(scene, id)!;
			const route = routeOf(arrow);
			return [
				...(bindingOf(arrow, "start")?.elementId === shapeId ? [route[0]!.y] : []),
				...(bindingOf(arrow, "end")?.elementId === shapeId ? [route.at(-1)!.y] : []),
			];
		});
	const drags = bars.flatMap(({ id }) =>
		[
			[[0, 36]],
			[[0, 100]],
			[[0, -200]],
			[[-320, 96]],
			[[320, 24]],
			[
				[-320, 0],
				[0, 24],
			],
			[
				[-320, 0],
				[320, 0],
				[0, 150],
			],
		].map((moves) => [id, moves] as const),
	);

	it.each(drags)("keeps order, then puts everything back after %s moves %j", (id, moves) => {
		const ids = new Set([id]);
		const drag = (scene: DrawingScene, [x, y]: readonly number[]) =>
			moveElements(scene, ids, { x: x!, y: y! });
		const away = moves.reduce(drag, original);
		for (const shape of shapesOf(original)) {
			const heights = joinedAt(away, shape.id);
			const wereInOrder = joinedAt(original, shape.id);
			expect(heights.toSorted((a, b) => a - b)).toEqual(
				wereInOrder
					.map((height, index) => ({ height, now: heights[index]! }))
					.toSorted((a, b) => a.height - b.height)
					.map(({ now }) => now),
			);
		}
		for (const arrow of away.elements.filter(isArrow))
			if (arrow["elbowed"] === true) expect(isSquare(routeOf(arrow))).toBe(true);
		const total = moves.reduce(([x, y], [dx, dy]) => [x! + dx!, y! + dy!], [0, 0]);
		const back = placesOf(drag(away, [-total[0]!, -total[1]!]));
		for (const [index, places] of placesOf(original).entries()) {
			expect(back[index]).toHaveLength(places.length);
			for (const [at, { x, y }] of places.entries()) {
				expect(back[index]![at]!.x).toBeCloseTo(x, 0);
				expect(back[index]![at]!.y).toBeCloseTo(y, 0);
			}
		}
	});

	it("keeps messages level through a small drag", () => {
		const straight = messages.filter((message) => routeOf(message).length === 2);
		expect(straight.length).toBeGreaterThan(0);
		for (const { id } of bars) {
			const away = moveElements(original, new Set([id]), { x: 0, y: 8 });
			const tilted = straight.filter((message) => {
				const [from, to] = routeOf(elementById(away, message.id)!);
				return Math.abs(from!.y - to!.y) > 0.1;
			});
			expect(tilted).toEqual([]);
		}
	});
});

it("puts a class's line and end labels back after its box squeezes them", () => {
	const original = drawn(classFixture);
	const canvas = original.elements.find(({ id }) => id === "node:Canvas")!;
	const ids = new Set(groupOf(original, canvas.id));
	const away = moveElements(original, ids, { x: -75, y: -50 });
	const back = moveElements(away, ids, { x: 75, y: 50 });
	for (const element of original.elements) {
		const [was, now] = [boxOf(element), boxOf(elementById(back, element.id)!)];
		expect(now.x).toBeCloseTo(was.x, 1);
		expect(now.y).toBeCloseTo(was.y, 1);
	}
});

it.each([
	["an optional table's ring", erFixture, /:optional:/u, 0],
	["a class's multiplicities and roles", classFixture, /:(?:from|to):/u, 30],
] as const)("keeps %s by its line when either end is dragged", (_what, diagram, marks, reach) => {
	const original = drawn(diagram);
	const marked = original.elements.filter(({ id }) => marks.test(id));
	const gapsOf = (scene: DrawingScene) =>
		marked.map(({ id }) => {
			const middle = middleOfBox(boxOf(elementById(scene, id)!));
			return Math.min(
				...scene.elements.filter(isArrow).map((arrow) => {
					const { offset } = nearestOnRoute(routeOf(arrow), middle);
					return Math.hypot(offset.x, offset.y);
				}),
			);
		});
	expect(marked.length).toBeGreaterThan(1);
	for (const { id } of shapesOf(original))
		for (const y of [8, -12, 85]) {
			const moved = moveElements(original, new Set(groupOf(original, id)), { x: 30, y });
			for (const gap of gapsOf(moved)) expect(gap).toBeLessThanOrEqual(reach + 0.5);
		}
});

it("draws an arrow as it was once shapes pushed together are pulled apart", () => {
	const above = createShape(sceneOf(), "diamond", { x: 0, y: 0, width: 184, height: 72 });
	const below = createShape(above.scene, "diamond", { x: 0, y: 168, width: 184, height: 72 });
	const { id, scene } = createConnector(below.scene, above.id, below.id)!;
	const pushed = moveElements(scene, new Set([below.id]), { x: -60, y: -96 });
	const parted = moveElements(pushed, new Set([below.id]), { x: 60, y: 96 });
	expect(elementById(parted, id)!["points"]).toEqual(elementById(scene, id)!["points"]);
});

it.each([
	[0.4, 0],
	[30, 37],
])("follows a shape with an arrow %d off upright by leaving it %d off", (off, kept) => {
	const above = createShape(sceneOf(), "rectangle", { x: 0, y: 0, width: 184, height: 72 });
	const below = createShape(above.scene, "rectangle", { x: 0, y: 168, width: 184, height: 72 });
	const { id, scene } = createConnector(below.scene, above.id, below.id)!;
	const points = [
		[0, 0],
		[off, 94],
	];
	const elements = scene.elements.map((arrow) => (arrow.id === id ? { ...arrow, points } : arrow));
	const moved = moveElements({ ...scene, elements }, new Set([below.id]), { x: 7, y: 0 });
	const [from, to] = routeOf(elementById(moved, id)!);
	expect(Math.abs(to!.x - from!.x - kept)).toBeLessThan(1);
});

it.each([
	["passes over", -140, 2],
	["stays clear of", -20, 3],
])("keeps an Excalidraw arrow outside its shape when that %s its bend", (_what, x, points) => {
	const orbit = (elementId: string, fixedPoint: readonly number[]) => ({
		elementId,
		fixedPoint,
		mode: "orbit",
	});
	const scene = sceneOf(
		element("from", { x: 200, width: 180, height: 80 }),
		element("to", { x: 0, y: 260, width: 180, height: 80 }),
		element("arrow", {
			type: "arrow",
			x: 195,
			y: 40,
			points: [
				[0, 0],
				[-105, 0],
				[-105, 215],
			],
			startBinding: orbit("from", [0, 0.5001]),
			endBinding: orbit("to", [0.5001, 0]),
		}),
	);
	const moved = moveElements(scene, new Set(["from"]), { x, y: 0 });
	const route = routeOf(elementById(moved, "arrow")!);
	expect(route).toHaveLength(points);
	expect(route[0]!.x < 200 + x || route[0]!.y > 80).toBe(true);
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

it("moves a group's own arrows and their labels into the frame its shapes join", () => {
	const joins = (elementId: string) => ({ elementId, focus: 0, gap: 0 });
	const arrow = (id: string, fields: Record<string, unknown>) =>
		element(id, {
			type: "arrow",
			frameId: "from",
			x: 40,
			y: 20,
			points: [
				[0, 0],
				[60, 0],
			],
			...fields,
		});
	const label = (containerId: string, fields: Record<string, unknown> = {}) =>
		element(`${containerId}-label`, { type: "text", containerId, frameId: "from", ...fields });
	const grouped = { groupIds: ["group"] };
	const scene = sceneOf(
		element("from", { type: "frame", width: 400, height: 400 }),
		element("to", { type: "frame", x: 900, width: 400, height: 400 }),
		element("a", { frameId: "from", groupIds: ["inner", "group"] }),
		element("b", { frameId: "from", ...grouped, x: 100 }),
		element("stays", { frameId: "from", x: 300 }),
		arrow("inside", { ...grouped, startBinding: joins("a"), endBinding: joins("b") }),
		label("inside", grouped),
		arrow("one-ended", { ...grouped, startBinding: joins("a") }),
		label("one-ended", grouped),
		arrow("leaving", { ...grouped, startBinding: joins("a"), endBinding: joins("stays") }),
		label("leaving", grouped),
		arrow("ungrouped", { startBinding: joins("a"), endBinding: joins("b") }),
		label("ungrouped"),
	);
	const framed = (ids: ReadonlySet<string>) => {
		const after = reframed(moveElements(scene, ids, { x: 900, y: 0 }), ids);
		return Object.fromEntries(
			after.elements.filter((part) => !isFrame(part)).map(({ frameId, id }) => [id, frameId]),
		);
	};
	const outside = {
		leaving: null,
		"leaving-label": null,
		stays: "from",
		ungrouped: null,
		"ungrouped-label": null,
	};
	expect(framed(new Set(groupOf(scene, "a")))).toEqual({
		...outside,
		a: "to",
		b: "to",
		inside: "to",
		"inside-label": "to",
		"one-ended": "to",
		"one-ended-label": "to",
	});
	expect(framed(new Set(["a"]))).toEqual({
		...outside,
		a: "to",
		b: "from",
		inside: null,
		"inside-label": null,
		"one-ended": null,
		"one-ended-label": null,
	});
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
