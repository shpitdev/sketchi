import { parseFlowchartDiagram } from "../../families/flowchart/document/diagram-validation";
import { renderFlowchartDiagram } from "../../families/flowchart/render";
import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { convertSceneToExcalidraw, validateExcalidrawScene } from "@sketchi/drawing/excalidraw";
import { boxesOverlap, boxWithin } from "../branch-label-geometry";
import {
	randomFlowcharts,
	randomGroupedFlowcharts,
	randomLanedFlowcharts,
	randomZonedFlowcharts,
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
	// The timeout only guards a hang.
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

	// Spine edges that run back along the flow show which flows wrapped.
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

	const pinSeeds = FULL ? 4 : 2;
	const pinCharts = [
		...flowcharts.slice(0, pinSeeds),
		...randomGroupedFlowcharts(pinSeeds, 20261020),
		...randomLanedFlowcharts(pinSeeds, 20261021),
		...randomZonedFlowcharts(pinSeeds, 20261019),
	];

	describe.each(["TB", "BT", "LR", "RL"] as const)("%s", (direction) => {
		it("keeps pin coordinates and clears other nodes without losing their containers", () => {
			let seed = 20261210;
			const pick = (count: number) => {
				seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
				return seed % count;
			};
			const failures = pinCharts.flatMap((spec, index) => {
				const diagram = parseFlowchartDiagram({
					...spec,
					type: "flowchart",
					layout: { direction, edgeRouting: "orthogonal" },
				}).pipe(Result.getOrThrow);
				const automatic = renderFlowchartDiagram(diagram);
				const [first, second] = index % 2 === 0 ? [2, 1] : [1, 2];
				const target = diagram.nodes[second]!;
				const targetBox = automatic.elements.find(
					(element) => element.type === "node" && element.nodeId === target.id,
				);
				if (targetBox?.type !== "node") throw new Error(`Missing node ${target.id}`);
				const nodes = diagram.nodes.map((node, i) => {
					if (i === first)
						return {
							...node,
							position: { x: targetBox.x + 10, y: targetBox.y + 10 },
							...(target.lane ? { lane: target.lane } : {}),
						};
					return i === second && !diagram.groups && !diagram.lanes && index % 2 === 0
						? { ...node, position: { x: -500 - pick(120), y: -pick(150) } }
						: node;
				});
				const scene = renderFlowchartDiagram({ ...diagram, nodes });
				const placed = scene.elements
					.filter((element) => element.type === "node")
					.filter((element) => element.id.startsWith("node:"));
				const byId = new Map(scene.elements.map((element) => [element.id, element]));
				const groups = scene.elements.filter(
					(element) =>
						(element.type === "frame" || element.type === "node") &&
						element.id.startsWith("group:"),
				);
				const lanes = scene.elements
					.filter((element) => element.type === "node")
					.filter((element) => element.rendererRole === "swimlane");
				const findings = [
					...diagonalRuns(scene),
					...validateExcalidrawScene(convertSceneToExcalidraw(scene)).issues.map(
						(issue) => issue.message,
					),
				];
				for (const [i, lane] of lanes.entries())
					for (const other of lanes.slice(i + 1))
						if (boxesOverlap(lane, other)) findings.push(`${lane.id} overlaps ${other.id}`);
				for (const node of nodes) {
					const draw = byId.get(`node:${node.id}`);
					if (draw?.type !== "node") {
						findings.push(`${node.id} is missing`);
						continue;
					}
					if (node.position && (draw.x !== node.position.x || draw.y !== node.position.y))
						findings.push(`${node.id} moved off its pin`);
					if (placed.some((other) => draw !== other && boxesOverlap(draw, other)))
						findings.push(`${node.id} overlaps another node`);
					const memberships = new Set<string>();
					for (
						let group = node.group;
						group;
						group = diagram.groups?.find(({ id }) => id === group)?.parent
					) {
						memberships.add(`group:${group}`);
						const frame = byId.get(`group:${group}`);
						if (
							!(
								frame &&
								(frame.type === "node" || frame.type === "frame") &&
								boxWithin(draw, frame)
							)
						)
							findings.push(`${node.id} outside ${group}`);
					}
					for (const frame of groups)
						if (
							(frame.type === "node" || frame.type === "frame") &&
							!memberships.has(frame.id) &&
							boxesOverlap(draw, frame)
						)
							findings.push(`${node.id} overlaps non-member ${frame.id}`);
					if (
						node.lane &&
						!lanes.some(
							(band) =>
								band.id.split(/[:@]/u)[1] === encodeURIComponent(node.lane!) &&
								boxWithin(draw, band),
						)
					)
						findings.push(`${node.id} outside ${node.lane}`);
				}
				return findings.map((finding) => `${index}: ${finding}`);
			});
			expect(failures).toEqual([]);
		}, 120_000);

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
