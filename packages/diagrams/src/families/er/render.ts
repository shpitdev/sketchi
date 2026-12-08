import {
	type CanvasArrowhead,
	estimateTextWidth,
	routingQualityFindings,
	routingQualityScale,
	type CanvasConnectorElement as ArrowSceneElement,
	type CanvasShapeElement as NodeSceneElement,
	type CanvasElement as SceneElement,
	type CanvasTextElement as TextSceneElement,
	type CanvasSpec,
} from "@sketchi/drawing";
import { type ErCardinality, type ErDiagram, erEntityName } from "./document";
import { type GraphInput } from "../../graph/graph-input";
import { type GraphAnchor } from "../../graph/graph-options";
import { arrowCrossings, arrowDetour } from "../../graph/layout-defects";
import { renderGraphDiagram } from "../../graph/render-graph/render-graph";
import { type ErPlacementOptions } from "./layout/columns";
import { layoutErDiagram } from "./layout/er-diagram-layout";
import { type OptionalRing, RING_SIZE } from "./layout/optional-rings";
import { type Candidate, candidateEnds, placeTables } from "./layout/place-tables";
import { END_RUN, MARK_REACH, PORT_STEP, endAnchors } from "./layout/ports";
import { type Link, linkOf } from "./layout/relationship-ends";
import {
	type PlacedTable,
	ROW_HEIGHT,
	type Table,
	type TableColumn,
	measureTable,
} from "./layout/table-boxes";
import { grownCandidate } from "./layout/table-growth";

/** Past this, a layout's export reads as a strip; a candidate pays for any excess. */
const READABLE_ASPECT = 2;
const HEADER_FILL = "#efe6ec";
/** A grown key row's tint, a lighter shade of the name band's. */
const KEY_BAND_FILL = "#f3ebef";
const KEY_COLOR = "#6a4e5c";
const TYPE_COLOR = "#6f6656";
const COLUMN_COLORS: Readonly<Record<TableColumn, string | undefined>> = {
	keys: KEY_COLOR,
	fields: undefined,
	types: TYPE_COLOR,
};

/** The head each end draws; an optional end adds a ring past it. */
const ER_ARROWHEADS: Readonly<Record<ErCardinality, CanvasArrowhead>> = {
	one: "crowfoot_one",
	"zero-or-one": "crowfoot_one",
	many: "crowfoot_many",
	"one-or-many": "crowfoot_one_or_many",
	"zero-or-many": "crowfoot_many",
};

function routedScene(
	diagram: ErDiagram,
	links: readonly Link[],
	placement: Candidate["placement"],
	anchors: Map<string, GraphAnchor>,
): CanvasSpec {
	const graph = {
		nodes: diagram.entities.map((entity) => ({
			id: entity.id,
			label: erEntityName(entity),
			kind: "entity",
			shape: "rectangle" as const,
		})),
		edges: links.map((link) => ({
			id: link.relationship.id,
			source: link.parent.entity,
			target: link.child.entity,

			...(link.relationship.label ? { label: link.relationship.label } : {}),
		})),
		layout: { direction: "LR", edgeRouting: "orthogonal" },
	} satisfies GraphInput;
	return renderGraphDiagram(graph, diagram, {
		placement: placement.boxes,
		anchors,
		endRun: END_RUN,
		// Lines out of one table stand a row apart, as its rows of text do.
		besideShared: ROW_HEIGHT,
	});
}

/**
 * Placements to try, each routed in full: from a layered start and from one
 * centered on the most linked table, each aiming at a few shapes from wide to
 * tall, and one that stacks linked tables freely, which suits a schema of a
 * few tables. Larger schemas try the first two only.
 */
const PLACEMENTS: readonly ErPlacementOptions[] = [
	...(["layered", "hub"] as const).flatMap((start) =>
		[1.6, 1.1, 0.7, 0.5].map((aspect) => ({ start, aspect, sameColumn: 1 })),
	),
	{ aspect: 0.5, sameColumn: 0 },
];
const LARGE_SCHEMA = 24;
const PLACEMENT_MARGIN = 0.75;

/**
 * Crossings plus reader-scale findings, judged at the scene's export size, any
 * too-long side, each bunch of ports closer than a step, and each end that
 * wraps around its own table, about what a reader counts as a flaw each; and
 * a little for each table a line within a column runs past.
 */
function routedCost(scene: CanvasSpec): number {
	const arrows = scene.elements.filter((e): e is ArrowSceneElement => e.type === "arrow");
	const aspect = Math.max(scene.width / scene.height, scene.height / scene.width);
	return (
		arrowCrossings(arrows) +
		routingQualityFindings(
			arrows.map((arrow) => ({
				id: arrow.id,
				points: arrow.points,
				sourceId: arrow.sourceNodeId,
				targetId: arrow.targetNodeId,
			})),
			routingQualityScale({ width: scene.width, height: scene.height }),
		).length +
		(aspect > READABLE_ASPECT ? 4 * (aspect - READABLE_ASPECT) : 0) +
		arrows.reduce((sum, arrow) => sum + arrowDetour(arrow, END_RUN), 0) +
		bunchedPorts(arrows) +
		wraps(scene, arrows) +
		PASSED_TABLE * passedTables(scene, arrows)
	);
}

/** Cost of each table a line within a column runs past beside it. */
const PASSED_TABLE = 0.25;

/**
 * Tables a line between two tables of one column runs past: those standing
 * between its two in that column, each a stretch the reader follows beside.
 */
function passedTables(scene: CanvasSpec, arrows: readonly ArrowSceneElement[]): number {
	const boxes = scene.elements.flatMap((element) => (element.type === "node" ? [element] : []));
	const byId = new Map(boxes.map((box) => [box.nodeId, box]));
	let count = 0;
	for (const arrow of arrows) {
		const [source, target] = [byId.get(arrow.sourceNodeId), byId.get(arrow.targetNodeId)];
		if (!source || !target || source === target) continue;
		if (!(source.x < target.x + target.width && target.x < source.x + source.width)) continue;
		const [low, high] = [
			Math.min(source.y + source.height, target.y + target.height),
			Math.max(source.y, target.y),
		];
		count += boxes.filter(
			(box) =>
				box !== source &&
				box !== target &&
				box.y >= low &&
				box.y + box.height <= high &&
				box.x < Math.max(source.x + source.width, target.x + target.width) &&
				Math.min(source.x, target.x) < box.x + box.width,
		).length;
	}
	return count;
}

/**
 * Ends that leave their table on the side away from a table in another
 * column, so the line wraps around its own table to get there.
 */
function wraps(scene: CanvasSpec, arrows: readonly ArrowSceneElement[]): number {
	const boxes = new Map(
		scene.elements.flatMap((element) =>
			element.type === "node" ? [[element.nodeId, element] as const] : [],
		),
	);
	let count = 0;
	for (const arrow of arrows) {
		const [source, target] = [boxes.get(arrow.sourceNodeId), boxes.get(arrow.targetNodeId)];
		if (!source || !target) continue;
		if (source.x < target.x + target.width && target.x < source.x + source.width) continue;
		for (const [tip, next, other] of [
			[arrow.points[0], arrow.points[1]!, arrow.points.at(-1)!],
			[arrow.points.at(-1)!, arrow.points.at(-2)!, arrow.points[0]],
		] as const)
			if ((next.x - tip.x) * (other.x - tip.x) < 0) count += 1;
	}
	return count;
}

/**
 * Runs of ports on one side of a table nearer than a port step: a reader
 * sees each run as one bunch of marks, a little worse for each further port.
 */
function bunchedPorts(arrows: readonly ArrowSceneElement[]): number {
	const sides = new Map<string, number[]>();
	for (const arrow of arrows)
		for (const [node, point] of [
			[arrow.sourceNodeId, arrow.points[0]],
			[arrow.targetNodeId, arrow.points.at(-1)!],
		] as const) {
			const key = `${node}\u0000${Math.round(point.x)}`;
			sides.set(key, [...(sides.get(key) ?? []), point.y]);
		}
	let bunches = 0;
	for (const ports of sides.values()) {
		ports.sort((a, b) => a - b);
		let inBunch = false;
		for (const [index, port] of ports.slice(1).entries()) {
			const near = port - ports[index]! < PORT_STEP - 0.01;
			if (near) bunches += inBunch ? 0.25 : 1;
			inBunch = near;
		}
	}
	return bunches;
}

function sceneOf(diagram: ErDiagram, candidate: Candidate): CanvasSpec {
	const anchors = endAnchors(
		candidate.tables,
		candidateEnds(candidate),
		candidate.placement.boxes,
		candidate.packed,
	);
	return routedScene(diagram, candidate.links, candidate.placement, anchors);
}

/**
 * What a reader counts against a scene, which a placement grown for its ends
 * must not worsen: crossings, reader-scale findings, detours, ends wrapping
 * their own table, tables a line runs past, marks on labels and the drawing's
 * long side.
 */
function flaws(scene: CanvasSpec) {
	const arrows = scene.elements.filter((e): e is ArrowSceneElement => e.type === "arrow");
	return {
		crossings: arrowCrossings(arrows),
		findings: routingQualityFindings(
			arrows.map((arrow) => ({
				id: arrow.id,
				points: arrow.points,
				sourceId: arrow.sourceNodeId,
				targetId: arrow.targetNodeId,
			})),
			routingQualityScale({ width: scene.width, height: scene.height }),
		).length,
		// A line more than twice the way between its ends, past a little slack, reads as a detour.
		detours: arrows.filter((arrow) => {
			const [start, end] = [arrow.points[0], arrow.points.at(-1)!];
			let length = 0;
			for (const [index, point] of arrow.points.slice(1).entries())
				length +=
					Math.abs(point.x - arrow.points[index]!.x) + Math.abs(point.y - arrow.points[index]!.y);
			return length > 2 * (Math.abs(end.x - start.x) + Math.abs(end.y - start.y)) + 120;
		}).length,
		wraps: wraps(scene, arrows),
		passed: passedTables(scene, arrows),
		marksOnLabels: marksOnLabels(scene, arrows),
		length: Math.max(scene.width, scene.height),
	};
}

/**
 * Ends whose bar or foot, past its tip as Excalidraw draws it, overlaps a
 * relationship's label.
 */
function marksOnLabels(scene: CanvasSpec, arrows: readonly ArrowSceneElement[]): number {
	const labels = scene.elements.flatMap((element) =>
		element.type === "text" && element.containerId === undefined
			? [
					{
						x: element.x,
						y: element.y,
						half:
							Math.min(
								element.maxWidth ?? Infinity,
								estimateTextWidth(element.text, element.fontSize),
							) / 2,
						height: (element.fontSize * 1.25) / 2,
					},
				]
			: [],
	);
	let count = 0;
	for (const arrow of arrows)
		for (const [tip, next] of [
			[arrow.points[0], arrow.points[1]!],
			[arrow.points.at(-1)!, arrow.points.at(-2)!],
		] as const) {
			const run = Math.hypot(next.x - tip.x, next.y - tip.y) || 1;
			const size = Math.min(20, run / 2);
			const [dx, dy] = [(next.x - tip.x) / run, (next.y - tip.y) / run];
			const [x0, x1] = [Math.min(tip.x, tip.x + dx * size), Math.max(tip.x, tip.x + dx * size)];
			const [y0, y1] = [Math.min(tip.y, tip.y + dy * size), Math.max(tip.y, tip.y + dy * size)];
			if (
				labels.some(
					(label) =>
						x0 - Math.abs(dy) * MARK_REACH < label.x + label.half &&
						label.x - label.half < x1 + Math.abs(dy) * MARK_REACH &&
						y0 - Math.abs(dx) * MARK_REACH < label.y + label.height &&
						label.y - label.height < y1 + Math.abs(dx) * MARK_REACH,
				)
			)
				count += 1;
		}
	return count;
}

/** Whether a scene draws no more of any flaw than another. */
function drawsNoWorse(after: CanvasSpec, before: CanvasSpec): boolean {
	const [next, current] = [flaws(after), flaws(before)];
	return (Object.keys(next) as (keyof typeof next)[]).every(
		(key) => next[key] <= current[key] + 1e-9,
	);
}

/**
 * Route each distinct candidate placement, then give the crowded rows of the
 * few that cross least room for their ends, and keep the one that then costs
 * least: rows that grow change which placement reads best.
 */
function bestScene(
	diagram: ErDiagram,
	tables: ReadonlyMap<string, Table>,
	links: readonly Link[],
): Placed {
	const options = diagram.entities.length > LARGE_SCHEMA ? PLACEMENTS.slice(0, 2) : PLACEMENTS;
	const tried = new Set<string>();
	const placed: (Placed & { readonly score: number })[] = [];
	for (const option of options) {
		const placement = placeTables(tables, links, option, new Map());
		const key = JSON.stringify([...placement.boxes, ...placement.sides]);
		if (tried.has(key)) continue;
		tried.add(key);
		const candidate = { tables, links, placement, option, packed: false };
		const scene = sceneOf(diagram, candidate);
		const cost = routedCost(scene);
		// Another placement must beat the first, layered one clearly, not by a fraction.
		placed.push({ scene, candidate, score: placed.length === 0 ? cost - PLACEMENT_MARGIN : cost });
		if (cost === 0) break;
	}
	return placed
		.toSorted((a, b) => a.score - b.score)
		.slice(0, FINISHED_PLACEMENTS)
		.map((start) => {
			const roomy = roomyScene(diagram, start);
			const margin = start === placed[0] ? PLACEMENT_MARGIN : 0;
			return { ...roomy, score: routedCost(roomy.scene) - margin };
		})
		.reduce((kept, next) => (next.score < kept.score ? next : kept));
}

/** How many of the placements that cross least have their crowded rows grown (bestScene). */
const FINISHED_PLACEMENTS = 3;

interface Placed {
	readonly scene: CanvasSpec;
	readonly candidate: Candidate;
}

/**
 * A candidate with its crowded rows grown, a line to each end, or, where that
 * draws worse, with their ends packed around each row's middle. Where both
 * draw worse they grow all the same, whichever way costs less: more than two
 * ends on one side of a plain row bunch their marks until a reader can't tell
 * which end belongs to which line.
 */
function roomyScene(diagram: ErDiagram, start: Placed): Placed {
	const grown: Placed[] = [];
	for (const packed of [false, true]) {
		const candidate = grownCandidate(diagram, { ...start.candidate, packed });
		if (candidate.tables === start.candidate.tables) return start;
		const scene = sceneOf(diagram, candidate);
		if (drawsNoWorse(scene, start.scene)) return { scene, candidate };
		grown.push({ scene, candidate });
	}
	return grown.reduce((kept, next) =>
		routedCost(next.scene) < routedCost(kept.scene) ? next : kept,
	);
}

function tableElements(
	placed: PlacedTable,
	diagram: ErDiagram,
): { readonly nodes: NodeSceneElement[]; readonly texts: TextSceneElement[] } {
	const { table } = placed;
	const { id } = table.entity;
	const groupIds = [`table:${id}`];
	const outline: NodeSceneElement = {
		type: "node",
		id: `node:${id}`,
		nodeId: id,
		kind: "entity",
		rendererRole: "er-table",
		shape: "rectangle",
		x: placed.outline.x,
		y: placed.outline.y,
		width: placed.outline.width,
		height: placed.outline.height,
		label: table.name,
		fillColor: diagram.style.backgroundColor,
		fillStyle: "solid",
		groupIds,
	};
	const band: NodeSceneElement = {
		type: "node",
		id: `node:${id}:header`,
		nodeId: `${id}:header`,
		kind: "entity-name",
		rendererRole: "er-table",
		shape: "rectangle",
		x: placed.nameBand.x,
		y: placed.nameBand.y,
		width: placed.nameBand.width,
		height: placed.nameBand.height,
		label: table.name,
		fillColor: HEADER_FILL,
		fillStyle: "solid",
		groupIds,
	};
	const name: TextSceneElement = {
		type: "text",
		id: `label:${id}:header`,
		containerId: band.id,
		x: placed.nameText.x,
		y: placed.nameText.y,
		text: table.name,
		fontSize: placed.nameText.fontSize,
		maxWidth: placed.nameText.maxWidth,
		groupIds,
	};
	return {
		nodes: [outline, band, ...keyRowElements(placed, groupIds)],
		texts: [name, ...cellElements(placed, groupIds)],
	};
}

function cellElements(placed: PlacedTable, groupIds: string[]): TextSceneElement[] {
	const { id } = placed.table.entity;
	return placed.cells.map((cell) => {
		const textColor = COLUMN_COLORS[cell.column];
		return {
			type: "text",
			id:
				cell.row === undefined
					? `text:${id}:${cell.column}`
					: `text:${id}:${cell.column}:${cell.row}`,
			x: cell.x,
			y: cell.y,
			text: cell.text,
			fontSize: cell.fontSize,
			lineHeight: cell.lineHeight,
			maxWidth: cell.maxWidth,
			textAlign: "left",
			...(textColor ? { textColor } : {}),
			groupIds,
		};
	});
}

function keyRowElements(placed: PlacedTable, groupIds: string[]): NodeSceneElement[] {
	const { id } = placed.table.entity;
	return placed.keyRows.map((row) => ({
		type: "node",
		id: `node:${id}:row:${row.index}`,
		nodeId: `${id}:row:${row.index}`,
		kind: "entity-key-row",
		rendererRole: "er-table",
		shape: "rectangle",
		x: row.x,
		y: row.y,
		width: row.width,
		height: row.height,
		label: row.label,
		fillColor: KEY_BAND_FILL,
		fillStyle: "solid",
		strokeColor: KEY_BAND_FILL,
		strokeWidth: 1,
		roughness: 0,
		groupIds,
	}));
}

function ringElement(ring: OptionalRing, diagram: ErDiagram): NodeSceneElement {
	return {
		type: "node",
		id: `node:${ring.entity}:optional:${ring.index}`,
		nodeId: `${ring.entity}:optional:${ring.index}`,
		kind: "optional",
		rendererRole: "er-optional",
		shape: "circle",
		x: ring.x,
		y: ring.y,
		width: ring.width,
		height: ring.height,
		label: "Optional end",
		fillColor: diagram.style.backgroundColor,
		fillStyle: "solid",
		strokeColor: diagram.style.accentColor,
		groupIds: [`table:${ring.entity}`],
	};
}

/**
 * Render an ER diagram: each entity a table (its name over a row per field,
 * with key markers and types in their own columns), each relationship an
 * orthogonal line from row to row with a crow's-foot end at each table.
 */
export function renderErDiagram(diagram: ErDiagram): CanvasSpec {
	const start = new Map(diagram.entities.map((entity) => [entity.id, measureTable(entity)]));
	const {
		scene,
		candidate: { tables, links },
	} = bestScene(
		diagram,
		start,
		diagram.relationships.map((relationship) => linkOf(relationship, start)),
	);
	const frames = new Map(
		scene.elements.flatMap((element) =>
			element.type === "node" ? [[element.nodeId, element] as const] : [],
		),
	);
	const routed = scene.elements.filter(
		(element): element is ArrowSceneElement => element.type === "arrow",
	);
	const layout = layoutErDiagram(
		diagram.entities.map((entity) => entity.id),
		tables,
		frames,
		routed,
		links,
	);
	const drawnTables = layout.tables.map((placed) => tableElements(placed, diagram));
	const rings = layout.rings.map((ring) => ringElement(ring, diagram));
	const linkById = new Map(links.map((link) => [link.relationship.id, link]));
	const arrows = routed.map((element): ArrowSceneElement => {
		const link = linkById.get(element.edgeId)!;
		return {
			...element,
			startArrowhead: ER_ARROWHEADS[link.parent.cardinality],
			endArrowhead: ER_ARROWHEADS[link.child.cardinality],
		};
	});
	const labels = scene.elements.filter(
		(element): element is TextSceneElement =>
			element.type === "text" && element.containerId === undefined,
	);
	const elements: SceneElement[] = [
		...drawnTables.flatMap((table) => [...table.nodes, ...table.texts]),
		...arrows,
		...rings,
		...labels,
	];
	return {
		...scene,
		elements,
		zOrder: elements.map((element) => element.id),
	};
}

/** A table's outline or name band keeps its role while it is still a plain rectangle. */
export function isStructurallyValidErTable(element: {
	readonly icon?: unknown;
	readonly id: string;
	readonly nodeId: string;
	readonly shape: string;
}): boolean {
	return (
		element.shape === "rectangle" &&
		element.icon === undefined &&
		element.id === `node:${element.nodeId}`
	);
}

/** An optional-end ring keeps its role while it is still a small round mark. */
export function isStructurallyValidErOptional(element: {
	readonly height: number;
	readonly icon?: unknown;
	readonly nodeId: string;
	readonly shape: string;
	readonly width: number;
}): boolean {
	return (
		(element.shape === "circle" || element.shape === "ellipse") &&
		element.icon === undefined &&
		element.nodeId.includes(":optional:") &&
		Math.max(element.width, element.height) <= 2 * RING_SIZE
	);
}
