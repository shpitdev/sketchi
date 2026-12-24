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
import {
	CANVAS_CROSSABLE_RENDERER_ROLES,
	embedCanvasIcons,
	segmentsFromPoints,
} from "@sketchi/drawing";
import { convertSceneToExcalidraw, validateExcalidrawScene } from "@sketchi/drawing/excalidraw";
import { Result } from "effect";
import { describe, expect, it } from "vitest";

import { overlaps } from "../src/scene/clear-label-place";
import {
	lineOf,
	middleOfRoute,
	nearestOnRoute,
	type Route,
	sharesRun,
} from "../src/scene/connector-routes";
import { groupOf, selectable } from "../src/scene/hit-test";
import { openedScene, readDrawing } from "../src/scene/opened-scene";
import { clipboardDrawing, excalidrawFileText } from "../src/scene/scene-clipboard";
import {
	createConnector,
	createShape,
	deletedWith,
	deleteElements,
	editableText,
	moveElements,
	moveLabel,
	reframed,
	renameElement,
	resizeElement,
} from "../src/scene/scene-edits";
import {
	ARROW_ENDS,
	type ArrowEnd,
	bindingOf,
	boxOf,
	type DrawingScene,
	elementById,
	isArrow,
	isContainer,
	isFrame,
	isOnSequence,
	isText,
	labelOf,
	middleOfBox,
	rendererRoleOf,
	routeOf,
	type SceneElement,
} from "../src/scene/scene-elements";
import { fragmentOf, insertFragment } from "../src/scene/scene-insert";
import { moveSelection } from "../src/scene/selection-moves";
import { runsThrough } from "../src/scene/shape-crossings";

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

const idAt = (arrow: SceneElement, end: ArrowEnd) => bindingOf(arrow, end)?.elementId;
const isCrossable = (shape: SceneElement) =>
	CANVAS_CROSSABLE_RENDERER_ROLES.some((role) => role === rendererRoleOf(shape));

const isSquare = (route: Route) => segmentsFromPoints(route).length === route.length - 1;

const LABEL_REACH = 30;

/** How far the edge of some words, or the middle of a ring, is from an arrow's line. */
function gapToLine(scene: DrawingScene, id: string, arrowId: string): number {
	const mark = elementById(scene, id)!;
	const box = boxOf(mark);
	const { height, width } = isText(mark) ? box : { height: 0, width: 0 };
	const { offset } = nearestOnRoute(routeOf(elementById(scene, arrowId)!), middleOfBox(box));
	return Math.hypot(
		Math.max(0, Math.abs(offset.x) - width / 2),
		Math.max(0, Math.abs(offset.y) - height / 2),
	);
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

	it("sends each edge round a shape dropped on it, and back once the shape has gone", () => {
		const arrows = original.elements.filter((element) => {
			const ends = ARROW_ENDS.map((end) => elementById(original, idAt(element, end) ?? ""));
			return (
				isArrow(element) &&
				isSquare(routeOf(element)) &&
				ends.every((shape) => shape && isContainer(shape) && !isCrossable(shape))
			);
		});
		const joined = new Set(arrows.flatMap((arrow) => ARROW_ENDS.map((end) => idAt(arrow, end)!)));
		for (const [index, arrow] of arrows.entries()) {
			const others = [...joined].filter((id) => ARROW_ENDS.every((end) => idAt(arrow, end) !== id));
			const dropped = elementById(original, others[index % others.length] ?? "");
			if (!dropped) continue;
			const ids = new Set(groupOf(original, dropped.id));
			const [from, to] = [middleOfBox(boxOf(dropped)), middleOfRoute(routeOf(arrow)).point];
			const delta = { x: Math.round(to.x - from.x), y: Math.round(to.y - from.y) };
			const away = moveElements(original, ids, delta);
			const { scene: reopened } = openedScene(JSON.parse(JSON.stringify(away)));
			const back = moveElements(reopened, ids, { x: -delta.x, y: -delta.y });
			const shape = { ...boxOf(elementById(away, dropped.id)!), outline: dropped.type };
			for (const standing of arrows) {
				if (ARROW_ENDS.some((end) => ids.has(idAt(standing, end)!))) continue;
				const now = elementById(away, standing.id)!;
				const label = labelOf(original, standing.id);
				const wasMet =
					runsThrough(routeOf(standing), shape) || (label && overlaps(boxOf(label), shape));
				if (!wasMet) expect(now).toBe(standing);
				expect(runsThrough(routeOf(now), shape)).toBe(false);
				for (const end of ARROW_ENDS) expect(idAt(now, end)).toBe(idAt(standing, end));
				for (const id of [standing.id, labelOf(original, standing.id)?.id ?? standing.id]) {
					const [was, is] = [original, back].map((scene) => boxOf(elementById(scene, id)!));
					expect(Math.hypot(is!.x - was!.x, is!.y - was!.y)).toBeLessThan(0.5);
				}
			}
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

it.each([
	["messages", sequenceFixture],
	["self-calls", selfMessageSequence],
] as const)(
	"keeps %s in order and readable while a bar is dragged away and back",
	(_what, diagram) => {
		const original = drawn(diagram);
		const messages = original.elements.filter(isArrow);
		const selfCalls = messages.filter((message) => message["elbowed"] === true);
		const joinsFromTop = messages
			.flatMap((message) =>
				ARROW_ENDS.map((end) => ({
					heightIn: (scene: DrawingScene) =>
						routeOf(elementById(scene, message.id)!).at(end === "start" ? 0 : -1)!.y,
					shapeId: bindingOf(message, end)?.elementId,
				})),
			)
			.toSorted((a, b) => a.heightIn(original) - b.heightIn(original));
		const expectReadable = (scene: DrawingScene) => {
			for (const shape of shapesOf(original)) {
				const heights = joinsFromTop
					.filter(({ shapeId }) => shapeId === shape.id)
					.map(({ heightIn }) => heightIn(scene));
				expect(heights).toEqual([...new Set(heights)].toSorted((a, b) => a - b));
			}
			for (const { id } of selfCalls) {
				const loop = elementById(scene, id)!;
				expect(isSquare(routeOf(loop))).toBe(true);
				expect(Math.min(boxOf(loop).width, boxOf(loop).height)).toBeGreaterThan(4);
				const label = labelOf(scene, id)!;
				expect(gapToLine(scene, label.id, id)).toBeGreaterThan(0);
				if (loop === elementById(original, id)) continue;
				const covered = scene.elements.filter(
					(text) => isText(text) && text.id !== label.id && overlaps(boxOf(label), boxOf(text)),
				);
				expect(covered).toEqual([]);
			}
			for (const message of messages) {
				const arrow = elementById(scene, message.id)!;
				for (const end of ARROW_ENDS)
					expect(bindingOf(arrow, end)?.elementId).toBe(bindingOf(message, end)?.elementId);
				expect(gapToLine(scene, labelOf(scene, arrow.id)!.id, arrow.id)).toBeLessThan(LABEL_REACH);
			}
		};
		const bars = original.elements.filter(
			(element) => rendererRoleOf(element) === "sequence-activation",
		);
		for (const { id } of bars)
			for (const [x, y] of [
				[0, 36],
				[0, -200],
				[320, 24],
			] as const) {
				const away = moveElements(original, new Set([id]), { x, y });
				expectReadable(away);
				const { scene: reopened } = readDrawing(excalidrawFileText(away))!;
				const back = moveElements(reopened, new Set([id]), { x: -x, y: -y });
				expectReadable(back);
				for (const { id: call } of selfCalls) {
					const [was, is] = [original, back].map((scene) => boxOf(labelOf(scene, call)!));
					expect(Math.hypot(is!.x - was!.x, is!.y - was!.y)).toBeLessThan(0.5);
				}
			}
	},
);

it.each([
	["an order's ring on", erFixture, "edge:places", /^node:orders:optional:/u, 1],
	["an item's ring on", erFixture, "edge:ordered-as", /^node:order_items:optional:/u, 1],
	["a class's words by", classFixture, "edge:canvas-holds", /^relationship:/u, LABEL_REACH],
] as const)(
	"keeps %s its own line when either end is dragged",
	(_what, diagram, line, marks, reach) => {
		const original = drawn(diagram);
		const marked = original.elements.filter(({ id }) => marks.test(id));
		expect(marked.length).toBeGreaterThan(0);
		for (const end of ARROW_ENDS) {
			const { elementId } = bindingOf(elementById(original, line)!, end)!;
			const ids = new Set(groupOf(original, elementId));
			for (const [x, y] of [
				[30, 8],
				[30, 85],
				[-75, -50],
			] as const) {
				const away = moveElements(original, ids, { x, y });
				const back = moveElements(away, ids, { x: -x, y: -y });
				for (const { id } of marked)
					for (const scene of [away, back]) expect(gapToLine(scene, id, line)).toBeLessThan(reach);
			}
		}
	},
);

it("keeps an arrow square and outside its shapes once they are pushed together and parted", () => {
	const above = createShape(sceneOf(), "diamond", { x: 0, y: 0, width: 184, height: 72 });
	const below = createShape(above.scene, "diamond", { x: 0, y: 168, width: 184, height: 72 });
	const { id, scene } = createConnector(below.scene, above.id, below.id)!;
	const pushed = moveElements(scene, new Set([below.id]), { x: -60, y: -96 });
	const parted = moveElements(pushed, new Set([below.id]), { x: 60, y: 96 });
	expect(isSquare(routeOf(elementById(parted, id)!))).toBe(true);
	expect(validateExcalidrawScene(parted).issues).toEqual([]);
});

it("keeps a label off its line and shapes in a gap too small for it, and puts it back after", () => {
	const above = createShape(sceneOf(), "rectangle", { x: 0, y: 0, width: 184, height: 72 });
	const below = createShape(above.scene, "rectangle", { x: 0, y: 168, width: 184, height: 72 });
	const { id, scene } = createConnector(below.scene, above.id, below.id)!;
	const labelled = renameElement(scene, id, "proceed to the next step");
	const placeIn = (drawing: DrawingScene) => boxOf(labelOf(drawing, id)!);
	const expectClear = (drawing: DrawingScene) => {
		expect(gapToLine(drawing, labelOf(drawing, id)!.id, id)).toBeGreaterThan(0);
		for (const shape of shapesOf(drawing))
			expect(overlaps(placeIn(drawing), boxOf(shape))).toBe(false);
	};
	expectClear(labelled);
	const squeezed = moveElements(labelled, new Set([below.id]), { x: 0, y: -84 });
	expectClear(squeezed);
	const { scene: reopened } = readDrawing(excalidrawFileText(squeezed))!;
	const parted = moveElements(reopened, new Set([below.id]), { x: 0, y: 84 });
	const [was, is] = [placeIn(labelled), placeIn(parted)];
	expect(Math.hypot(is.x - was.x, is.y - was.y)).toBeLessThan(0.5);
});

it.each([
	["upright", 0.4, false],
	["sloped", 30, true],
])("keeps an arrow drawn %s that way when its shape is nudged", (_what, off, isSloped) => {
	const above = createShape(sceneOf(), "rectangle", { x: 0, y: 0, width: 184, height: 72 });
	const below = createShape(above.scene, "rectangle", { x: 0, y: 168, width: 184, height: 72 });
	const { id, scene } = createConnector(below.scene, above.id, below.id)!;
	const points = [
		[0, 0],
		[off, 94],
	];
	const elements = scene.elements.map((arrow) => (arrow.id === id ? { ...arrow, points } : arrow));
	const moved = moveElements({ ...scene, elements }, new Set([below.id]), { x: 7, y: 0 });
	expect(isSquare(routeOf(elementById(moved, id)!))).toBe(!isSloped);
});

it.each([
	["passes over", -140, []],
	["stays clear of", -20, [{ x: 90, y: 40 }]],
])("keeps an Excalidraw arrow outside its shape when that %s its bend", (_what, x, keptBends) => {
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
	expect(route).toEqual(expect.arrayContaining(keptBends));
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
		const back = insertFragment(left, fragmentOf(scene, gone), { x: 24, y: 24 }, scene, true);
		const idsOf = ({ elements }: DrawingScene) => elements.map((element) => element.id).toSorted();
		expect(idsOf(back.scene)).toEqual(idsOf(scene));
		expect(elementById(back.scene, id)).toBeDefined();
		expect(faultsOf(back.scene)).toEqual([]);
	});
});

describe("cutting one bar of a self-message and pasting it back", () => {
	const original = drawn(selfMessageSequence);
	const messages = original.elements.filter(isArrow);
	const joinedBars = (arrow: SceneElement) => ARROW_ENDS.map((end) => idAt(arrow, end)!);
	const betweenBars = messages.filter(
		(arrow) =>
			arrow["elbowed"] === true && joinedBars(arrow).every((id) => id.includes(":activation:")),
	);
	const cases = betweenBars.flatMap((message) =>
		joinedBars(message).map((bar) => [message.id, bar] as const),
	);

	const putBack = (scene: DrawingScene, bar: string) => {
		const gone = deletedWith(scene, new Set([bar]));
		const left = deleteElements(scene, new Set([bar]));
		const back = insertFragment(left, fragmentOf(scene, gone), { x: 24, y: 24 }, scene, true);
		return { ...back, pasted: back.ids.find((id) => !gone.has(id))! };
	};
	const nudged = (scene: DrawingScene, bar: string, x: number, y: number) =>
		moveSelection(scene, [bar], { x, y });

	const expectClear = (scene: DrawingScene, messageId: string) => {
		const label = labelOf(scene, messageId)!;
		const box = boxOf(label);
		const covered = scene.elements.filter((other) => {
			if (other.id === label.id) return false;
			if (isArrow(other)) return runsThrough(routeOf(other), { ...box, outline: "rectangle" });
			return (isOnSequence(other) || isText(other)) && overlaps(box, boxOf(other));
		});
		expect(covered.map(({ id }) => id)).toEqual([]);
	};

	it.each(cases)("keeps the label of %s readable after %s is cut", (messageId, bar) => {
		const { ids, pasted, scene } = putBack(original, bar);
		expect(ids).toContain(messageId);
		for (const message of messages)
			expect(joinedBars(elementById(scene, message.id)!)).toEqual(
				joinedBars(message).map((id) => (id === bar ? pasted : id)),
			);
		expectClear(scene, messageId);
		for (const [x, y] of [
			[25, 0],
			[-25, 0],
			[0, 25],
		] as const) {
			let moved = scene;
			for (let press = 0; press < 4; press += 1) {
				moved = nudged(moved, pasted, x, y);
				expectClear(moved, messageId);
			}
		}
	});

	it.each([
		...cases.map(([messageId, bar]) => [messageId, bar, "in open space", 1500, 0] as const),
		["arrow:validate", "node:idp:lifeline:activation:validate", "down its loop", 0, 5],
		["arrow:validate", "node:idp:lifeline:activation:sign-in", "onto that bar", -60, -35],
	] as const)(
		"moves the label of %s with %s when a person put it %s",
		(messageId, bar, _where, x, y) => {
			const labelId = labelOf(original, messageId)!.id;
			const placed = moveLabel(original, labelId, { x, y });
			const { pasted, scene } = putBack(placed, bar);
			const moved = nudged(scene, pasted, 5, 0);
			const [was, back, is] = [placed, scene, moved].map((drawing) =>
				boxOf(elementById(drawing, labelId)!),
			);
			expect(Math.hypot(back!.x - was!.x - 24, back!.y - was!.y - 24)).toBeLessThan(0.5);
			expect(Math.hypot(is!.x - back!.x, is!.y - back!.y)).toBeLessThan(6);
		},
	);

	it("carries a label a person put on a bar along with that bar", () => {
		const labelId = labelOf(original, "arrow:validate")!.id;
		const placed = moveLabel(original, labelId, { x: -60, y: -35 });
		let { pasted, scene } = putBack(placed, "node:idp:lifeline:activation:sign-in");
		const fromBar = () => {
			const [label, bar] = [labelId, pasted].map((id) => boxOf(elementById(scene, id)!));
			return [label!.x - bar!.x, label!.y - bar!.y].map(Math.round);
		};
		const put = fromBar();
		for (let press = 0; press < 4; press += 1) {
			scene = nudged(scene, pasted, 25, 0);
			expect(fromBar()).toEqual(put);
		}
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
