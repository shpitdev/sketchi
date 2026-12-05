import { parseFlowchartDiagram } from "../../families/flowchart/document";
import { renderFlowchartDiagram } from "../../families/flowchart/render";
import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { convertSceneToExcalidraw, validateExcalidrawScene } from "@sketchi/drawing/excalidraw";
import {
	randomFlowcharts,
	FULL,
	diagonalRuns,
	randomLongFlows,
	aroundTheBands,
	routingCounts,
	worseThanPinned,
	MAIN_ROUTING,
	moreHeadsThanPinned,
	moreSharedThanPinned,
	moreTouchesThanPinned,
	KNOWN_AROUND_THE_BANDS,
	PLAIN_DIRECT_FAILURES,
	ownEndStrays,
	curvedStrays,
} from "./routing-fuzz-helpers";

describe("routing fuzz", () => {
	// Full proof: 40 flowcharts x 3 routing modes x 4 directions = 480 exports. Locally 4320
	// exports over six seeds had none worse than main, and none invalid orthogonally;
	// main fails 7-12 of these 40 per direction orthogonally. The timeout only guards a hang.
	const flowcharts = randomFlowcharts(FULL ? 40 : 4);
	const failures = (
		direction: "TB" | "BT" | "LR" | "RL",
		edgeRouting: "orthogonal" | "straight" | "curved",
	) =>
		flowcharts.flatMap((spec, index) => {
			const diagram = parseFlowchartDiagram({
				...spec,
				type: "flowchart",
				layout: { direction, edgeRouting },
			}).pipe(Result.getOrThrow);
			const scene = renderFlowchartDiagram(diagram);
			const issues = [
				...validateExcalidrawScene(convertSceneToExcalidraw(scene)).issues,
				...(edgeRouting === "orthogonal" ? diagonalRuns(scene) : []),
			];
			return issues.length > 0 ? [index] : [];
		});

	// Long flows wrap into bands only when the wrapped layout routes no worse; it
	// must never cost a valid export. Spine edges that run back along the flow
	// show which flows wrapped.
	const longFlows = randomLongFlows(30);
	const longFlowExports = (direction: "TB" | "BT" | "LR" | "RL") =>
		longFlows.map((spec) => {
			const scene = renderFlowchartDiagram(
				parseFlowchartDiagram({
					...spec,
					type: "flowchart",
					layout: { direction, edgeRouting: "orthogonal" },
				}).pipe(Result.getOrThrow),
			);
			const nodes = new Map(
				scene.elements.flatMap((e) => (e.type === "node" ? [[e.nodeId, e] as const] : [])),
			);
			const along = (id: string) => {
				const node = nodes.get(id)!;
				const vertical = direction === "TB" || direction === "BT";
				const value = vertical ? node.y + node.height / 2 : node.x + node.width / 2;
				return direction === "TB" || direction === "LR" ? value : -value;
			};
			const spine = spec.edges.filter((edge) => edge.id.startsWith("s"));
			const continuations = new Set(
				spine.filter((edge) => along(edge.target) < along(edge.source)).map((edge) => edge.id),
			);
			return {
				around: aroundTheBands(scene, direction, spine, continuations),
				issues:
					validateExcalidrawScene(convertSceneToExcalidraw(scene)).issues.length +
					diagonalRuns(scene).length,
				wrapped: continuations.size > 0,
			};
		});

	// Rendered flowcharts with more crossings or reader-scale findings than main.
	const worseThanMain = (direction: "TB" | "BT" | "LR" | "RL") =>
		(
			[
				["flowcharts", flowcharts],
				["longFlows", longFlows],
			] as const
		).flatMap(([set, specs]) => {
			const counts = specs.map((spec) =>
				routingCounts(
					renderFlowchartDiagram(
						parseFlowchartDiagram({
							...spec,
							type: "flowchart",
							layout: { direction, edgeRouting: "orthogonal" },
						}).pipe(Result.getOrThrow),
					),
				),
			);
			if (process.env.PRINT_ROUTING)
				console.log(
					"PIN",
					set,
					direction,
					counts
						.map((c) => `${c.crossings}/${c.findings}/${c.heads}/${c.shared}/${c.touches}`)
						.join(" "),
				);
			return [
				...worseThanPinned(set, counts, MAIN_ROUTING[set][direction]),
				...moreHeadsThanPinned(set, direction, counts),
				...moreSharedThanPinned(set, direction, counts),
				...moreTouchesThanPinned(set, direction, counts),
			];
		});

	describe.each(["TB", "BT", "LR", "RL"] as const)("%s", (direction) => {
		it("draws no flowchart with more crossings or reader-scale findings than main", () => {
			expect(worseThanMain(direction)).toEqual([]);
		}, 60_000);

		it("exports every random flowchart orthogonal and without validator issues when routed orthogonally", () => {
			expect(failures(direction, "orthogonal")).toEqual([]);
		}, 60_000);

		it("exports every random long flow without validator issues, wrapped or not, stepping through the gap between bands", () => {
			const exports = longFlowExports(direction);
			expect(exports.filter((result) => result.issues > 0)).toEqual([]);
			expect(exports.filter((result) => result.wrapped).length).toBeGreaterThan(5);
			expect(
				exports.flatMap((result, index) =>
					KNOWN_AROUND_THE_BANDS[direction].includes(index)
						? []
						: result.around.map((failure) => `${index}: ${failure}`),
				),
			).toEqual([]);
		}, 60_000);

		it("never exports a straight flowchart with issues that main exports cleanly", () => {
			const allowed = PLAIN_DIRECT_FAILURES[direction];
			expect(failures(direction, "straight").filter((index) => !allowed.includes(index))).toEqual(
				[],
			);
		}, 60_000);

		it("routes no line into its own end node's drawn shape past the run that meets it", () => {
			const strays = [...flowcharts, ...(FULL ? longFlows : [])].flatMap((spec, index) =>
				ownEndStrays(
					renderFlowchartDiagram(
						parseFlowchartDiagram({
							...spec,
							type: "flowchart",
							layout: { direction, edgeRouting: "orthogonal" },
						}).pipe(Result.getOrThrow),
					),
				).map((stray) => `${index} ${stray}`),
			);
			expect(strays).toEqual([]);
		}, 60_000);

		it("exports every random flowchart curved without validator issues", () => {
			expect(failures(direction, "curved")).toEqual([]);
		}, 60_000);

		it("curves every line along its route, into no node past the runs that meet it and no label its route kept clear", () => {
			const strays = flowcharts.flatMap((spec, index) => {
				const [curved, square] = (["curved", "orthogonal"] as const).map((edgeRouting) =>
					renderFlowchartDiagram(
						parseFlowchartDiagram({
							...spec,
							type: "flowchart",
							layout: { direction, edgeRouting },
						}).pipe(Result.getOrThrow),
					),
				);
				return curvedStrays(curved!, square!).map((stray) => `${index} ${stray}`);
			});
			expect(strays).toEqual([]);
		}, 120_000);
	});
});
