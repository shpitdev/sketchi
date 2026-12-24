import type { CanvasSpec } from "@sketchi/drawing";
import type { FlowchartDiagram } from "../../families/flowchart/document/diagram-schemas";
import { parseFlowchartDiagram } from "../../families/flowchart/document/diagram-validation";
import { renderFlowchartDiagram } from "../../families/flowchart/render";
import { getCanvasValidationIssues } from "@sketchi/drawing";
import { zoneRegionIssues } from "./region-checks";
import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { convertSceneToExcalidraw, validateExcalidrawScene } from "@sketchi/drawing/excalidraw";
import {
	randomZonedFlowcharts,
	withArrowsToZones,
	FULL,
	diagonalRuns,
	ZONED_LABEL_DEFECTS,
	LARGE_ZONED_LABEL_DEFECTS,
	routingCounts,
	worseThanPinned,
	ZONED_ROUTING,
	moreHeadsThanPinned,
	moreSharedThanPinned,
	moreTouchesThanPinned,
	ownEndStrays,
	curvedStrays,
} from "./routing-fuzz-helpers";

const exportFailures = (scene: CanvasSpec, diagram: FlowchartDiagram) => [
	...validateExcalidrawScene(convertSceneToExcalidraw(scene)).issues.map((issue) => issue.message),
	...diagonalRuns(scene),
	...zoneRegionIssues(scene, diagram).map((issue) => issue.message),
	...getCanvasValidationIssues(scene).map((issue) => issue.message),
];

describe("zoned routing fuzz", () => {
	const flowcharts = randomZonedFlowcharts(FULL ? 30 : 4, 20261019);
	const scenes = new Map<string, CanvasSpec[]>();
	const parsed = (direction: "TB" | "BT" | "LR" | "RL") =>
		flowcharts.map((spec) =>
			parseFlowchartDiagram({
				...spec,
				type: "flowchart",
				layout: { direction, edgeRouting: "orthogonal" },
			}).pipe(Result.getOrThrow),
		);
	const rendered = (direction: "TB" | "BT" | "LR" | "RL") => {
		if (!scenes.has(direction))
			scenes.set(
				direction,
				parsed(direction).map((diagram) => renderFlowchartDiagram(diagram)),
			);
		return scenes.get(direction)!;
	};

	describe.each(["TB", "BT", "LR", "RL"] as const)("%s", (direction) => {
		it("exports every zoned flowchart with its zones nested, apart and clear", () => {
			const diagrams = parsed(direction);
			const failures = rendered(direction).flatMap((scene, index) =>
				exportFailures(scene, diagrams[index]!).map((failure) => `${index}: ${failure}`),
			);
			expect(
				failures.filter((failure) => !ZONED_LABEL_DEFECTS[direction].includes(failure)),
			).toEqual([]);
		}, 120_000);

		it("draws no zoned flowchart with more crossings or reader-scale findings than pinned", () => {
			const counts = rendered(direction).map((scene) => routingCounts(scene));
			if (process.env.PRINT_ROUTING)
				console.log(
					"PIN zoned",
					direction,
					counts
						.map((c) => `${c.crossings}/${c.findings}/${c.heads}/${c.shared}/${c.touches}`)
						.join(" "),
				);
			expect(worseThanPinned("zoned", counts, ZONED_ROUTING[direction], false)).toEqual([]);
			expect(moreHeadsThanPinned("zoned", direction, counts)).toEqual([]);
			expect(moreSharedThanPinned("zoned", direction, counts)).toEqual([]);
			expect(moreTouchesThanPinned("zoned", direction, counts)).toEqual([]);
		}, 120_000);

		it("routes no zoned line into its own end node's drawn shape past the run that meets it", () => {
			expect(
				rendered(direction).flatMap((scene, index) =>
					ownEndStrays(scene).map((stray) => `${index} ${stray}`),
				),
			).toEqual([]);
		}, 120_000);

		it("curves every zoned flowchart into no node, no zone neither end is in, and out of none both are", () => {
			const strays = parsed(direction).flatMap((diagram, index) =>
				curvedStrays(
					renderFlowchartDiagram({
						...diagram,
						layout: { ...diagram.layout, edgeRouting: "curved" },
					}),
					rendered(direction)[index]!,
				).map((stray) => `${index} ${stray}`),
			);
			expect(strays).toEqual([]);
		}, 120_000);
	});

	describe.each(["TB", "LR"] as const)("with arrows that end on zones, %s", (direction) => {
		const diagrams = parsed(direction).map((diagram, index) =>
			withArrowsToZones(diagram, 20261224 + index),
		);
		let drawn: CanvasSpec[] | undefined;
		const draw = () => (drawn ??= diagrams.map((diagram) => renderFlowchartDiagram(diagram)));

		it("exports every zone nested, apart and clear", () => {
			expect(
				draw().flatMap((scene, index) =>
					[...exportFailures(scene, diagrams[index]!), ...ownEndStrays(scene)].map(
						(failure) => `${index}: ${failure}`,
					),
				),
			).toEqual([]);
		}, 240_000);

		it("curves every line into no node, no zone it ends on and no zone neither end is in", () => {
			expect(
				diagrams.flatMap((diagram, index) =>
					curvedStrays(
						renderFlowchartDiagram({
							...diagram,
							layout: { ...diagram.layout, edgeRouting: "curved" },
						}),
						draw()[index]!,
					).map((stray) => `${index}: ${stray}`),
				),
			).toEqual([]);
		}, 240_000);

		it("keeps a pinned part in place and every line clear of the other parts", () => {
			expect(
				diagrams.flatMap((diagram, index) => {
					const pinned = diagram.nodes[1]!;
					const boxOf = (scene: CanvasSpec) => {
						const box = scene.elements.find((element) => element.id === `node:${pinned.id}`);
						if (box?.type !== "node") throw new Error(`Missing node ${pinned.id}`);
						return { x: box.x, y: box.y };
					};
					const automatic = boxOf(draw()[index]!);
					const position = { x: automatic.x + 60, y: automatic.y + 40 };
					const scene = renderFlowchartDiagram({
						...diagram,
						nodes: diagram.nodes.map((node) => (node === pinned ? { ...node, position } : node)),
					});
					expect(boxOf(scene)).toEqual(position);
					return [
						...diagonalRuns(scene),
						...validateExcalidrawScene(convertSceneToExcalidraw(scene)).issues.map(
							(issue) => issue.message,
						),
					].map((failure) => `${index}: ${failure}`);
				}),
			).toEqual([]);
		}, 240_000);
	});

	it.each(["TB", "LR"] as const)(
		"exports flowcharts of 9 to 16 zones with their zones nested, apart and clear in %s",
		(direction) => {
			const failures = randomZonedFlowcharts(FULL ? 20 : 3, 20261224, 9, 16).flatMap(
				(spec, index) => {
					const diagram = parseFlowchartDiagram({
						...spec,
						type: "flowchart",
						layout: { direction, edgeRouting: "orthogonal" },
					}).pipe(Result.getOrThrow);
					return exportFailures(renderFlowchartDiagram(diagram), diagram).map(
						(failure) => `${index}: ${failure}`,
					);
				},
			);
			expect(
				failures.filter((failure) => !LARGE_ZONED_LABEL_DEFECTS[direction].includes(failure)),
			).toEqual([]);
		},
		240_000,
	);

	it.each(["TB", "BT", "LR", "RL"] as const)(
		"routes zoned flowcharts 0, 2 and 3 clear of their own ends' shapes in %s",
		(direction) => {
			expect(
				[0, 2, 3].flatMap((index) =>
					ownEndStrays(rendered(direction)[index]!).map((stray) => `${index} ${stray}`),
				),
			).toEqual([]);
		},
		120_000,
	);
});
