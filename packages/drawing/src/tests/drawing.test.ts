import { describe, expect, it } from "vitest";

import {
	CANVAS_NODE_ICON,
	CANVAS_SPEC_VERSION,
	compileCanvasSpec,
	embedCanvasIcons,
	getCanvasValidationIssues,
	type CanvasIconAsset,
	type CanvasShapeElement,
	type CanvasSpec,
} from "../index";
import { convertSceneToExcalidraw, validateExcalidrawScene } from "../excalidraw";

type Elements = CanvasSpec["elements"];

function canvas(elements: Elements, overrides: Partial<CanvasSpec> = {}): CanvasSpec {
	return {
		kind: "canvas",
		version: CANVAS_SPEC_VERSION,
		diagramId: "drawing-test",
		title: "Drawing test",
		width: 600,
		height: 400,
		accentColor: "#111827",
		backgroundColor: "#ffffff",
		elements,
		layers: [],
		layouts: [],
		zOrder: elements.map((element) => element.id),
		...overrides,
	};
}

function node(id: string, overrides: Partial<CanvasShapeElement> = {}): CanvasShapeElement {
	return {
		type: "node",
		id,
		nodeId: id,
		shape: "rectangle",
		x: 0,
		y: 0,
		width: 160,
		height: 80,
		label: id.toUpperCase(),
		...overrides,
	};
}

/** Two nodes a row layout places apart, an arrow between them and a free text. */
const flow = canvas(
	[
		node("a"),
		node("b"),
		{
			type: "arrow",
			id: "a-b",
			edgeId: "a-b",
			sourceNodeId: "a",
			targetNodeId: "b",
			points: [
				{ x: 0, y: 0 },
				{ x: 1, y: 1 },
			],
		},
	],
	{ layouts: [{ type: "row", ids: ["a", "b"], x: 40, y: 120, gap: 200 }] },
);

type FileElement = ReturnType<typeof convertSceneToExcalidraw>["elements"][number];

/** Serialized elements keep every field as unknown; these are the ones the checks read. */
const placed = (element: FileElement) =>
	element as FileElement & {
		x: number;
		y: number;
		width: number;
		points?: readonly (readonly [number, number])[];
		boundElements?: readonly { id: string }[] | null;
	};

describe("canvas in, Excalidraw file out", () => {
	it("compiles layouts and bindings into a file with no validator issues", () => {
		const compiled = compileCanvasSpec(flow);
		const file = convertSceneToExcalidraw(compiled);
		const byId = new Map(file.elements.map((element) => [element.id, element]));
		const [a, b, arrow] = ["a", "b", "a-b"].map((id) => placed(byId.get(id)!));

		expect(validateExcalidrawScene(file).issues).toEqual([]);
		expect(b!.x - (a!.x + a!.width)).toBeGreaterThanOrEqual(200);
		const points = arrow!.points!;
		const [start, end] = [arrow!.x + points[0]![0], arrow!.x + points.at(-1)![0]];
		// Bound ends stop within Excalidraw's binding gap of the shape they meet.
		expect(start - (a!.x + a!.width)).toSatisfy((gap: number) => gap >= 0 && gap < 10);
		expect(b!.x - end).toSatisfy((gap: number) => gap >= 0 && gap < 10);
	});
});

describe("icon embedding safety", () => {
	const DOCKER: CanvasIconAsset = {
		name: "Docker",
		svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"/>',
	};

	it("never resolves prototype members as icon assets", () => {
		const slugs = ["constructor", "__proto__", "toString", "hasOwnProperty"];
		const result = embedCanvasIcons(
			canvas(slugs.map((slug, index) => node(`n${index}`, { icon: { slug, size: 28 } }))),
			() => undefined,
		);
		expect(result.dropped.map(({ reason }) => reason)).toEqual(slugs.map(() => "unavailable"));
		expect(result.scene.icons).toBeUndefined();
		for (const slug of slugs) {
			const issues = getCanvasValidationIssues(
				canvas([node("a", { icon: { slug, size: 28 } })], { icons: {} }),
			);
			expect(issues.map((issue) => issue.code)).toEqual(["invalid_icon"]);
		}
		const own = embedCanvasIcons(
			canvas([node("a", { icon: { slug: "constructor", size: 28 } })]),
			() => DOCKER,
		);
		expect(Object.hasOwn(own.scene.icons ?? {}, "constructor")).toBe(true);
	});

	it("drops an oversized asset and icons past the scene budget", () => {
		const slugs = Array.from({ length: 14 }, (_, index) => `mark-${index}`);
		const result = embedCanvasIcons(
			canvas([
				node("huge", { icon: { slug: "huge", size: 28 } }),
				...slugs.map((slug) => node(slug, { icon: { slug, size: 28 } })),
			]),
			(slug) => ({
				name: slug,
				svg:
					slug === "huge"
						? "x".repeat(CANVAS_NODE_ICON.maxAssetBytes + 1)
						: `<svg>${"x".repeat(CANVAS_NODE_ICON.maxAssetBytes - 11)}</svg>`,
			}),
		);
		expect(result.dropped.map(({ slug, reason }) => [slug, reason])).toEqual([
			["huge", "unavailable"],
			["mark-12", "budget"],
			["mark-13", "budget"],
		]);
		expect(getCanvasValidationIssues(result.scene)).toEqual([]);
	});
});
