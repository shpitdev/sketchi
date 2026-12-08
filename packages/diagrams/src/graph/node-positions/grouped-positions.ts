import { type GraphGroup, type GraphInput } from "../graph-input";
import {
	type CanvasNodeIcon,
	CANVAS_GROUP_ICON,
	type CanvasShapeElement as NodeSceneElement,
	canvasFrameNameWidth,
	canvasGroupIconRun,
	CANVAS_FRAME_NAME,
	AXIS_ALIGNED_EPSILON,
	canvasGroupIconBox,
	canvasFrameNameBox,
} from "@sketchi/drawing";
import { PORT_SPACING, PORT_PADDING, ARRIVAL_SPACING, portKey } from "../port-geometry";
import {
	flowEdges,
	type GroupStructure,
	type GroupLevel,
	groupUnitId,
	nodeOrderMap,
	GROUP_UNIT_PREFIX,
} from "../topology";
import {
	type ConnectionEdge,
	type Arrangement,
	type PositionedLayout,
	type GroupBlock,
	type PlacedUnit,
	type Box,
	type GroupFrame,
} from "../layout-types";
import {
	boundsOf,
	GROUP_LABEL_BAND,
	ZONE_LABEL_INSET,
	ZONE_HEADER,
	groupRoot,
	groupRoots,
	zoneLabelBox,
} from "../containers";
import { padBox } from "../branch-label-geometry";
import { NO_WRAP, PLAIN_ARRANGEMENT } from "../plain-arrangement";
import { ACROSS_DIRECTION } from "./rank-layout";
import { positionNodes } from "./plain-positions";

const GROUP_PADDING = 40;

const ZONE_PADDING = 24;

export const TOP_LEVEL = "";

function groupIcon(group: GraphGroup): CanvasNodeIcon | undefined {
	return group.icon ? { slug: group.icon.slug, size: CANVAS_GROUP_ICON.size } : undefined;
}

interface GroupedPlacement {
	readonly diagram: GraphInput;
	readonly structure: GroupStructure;
	readonly arrangement: Arrangement;
	readonly stubReach: ReadonlyMap<string, number>;
	readonly slack: ReadonlyMap<string, number>;
	readonly vertical: boolean;
	readonly zoned: boolean;
	readonly band: number;
	readonly sizes: Map<string, { width: number; height: number }>;
	readonly reach: Map<string, number>;
	readonly levels: ReadonlyMap<string, GroupLevel>;
	readonly blocks: Map<string, GroupBlock>;
	readonly centers: Map<string, number>;
	readonly turned: ReadonlySet<string>;
}

/**
 * Lay out each group's members as a flow of their own, then the top level with
 * every group as one block among the ungrouped nodes, so a group's members stay
 * together and no two groups, or a group and an outside node, overlap. A nested
 * group is one block in its parent's flow the same way, laid out first. Each
 * frame keeps a band above it for its name, and each zone a header strip
 * inside its top for its label. Vertical flows enter and leave a group through
 * its top, so there the group widens until the top row's ports clear its name.
 */
export function positionGroupedNodes(
	diagram: GraphInput,
	structure: GroupStructure,
	minimumSizes: ReadonlyMap<string, { width: number; height: number }>,
	stubReach: ReadonlyMap<string, number>,
	arrangement: Arrangement,
	slack: ReadonlyMap<string, number>,
): PositionedLayout {
	const vertical = diagram.layout.direction === "TB" || diagram.layout.direction === "BT";
	const { zoned } = structure;
	const placement: GroupedPlacement = {
		arrangement,
		band: zoned ? 0 : GROUP_LABEL_BAND,
		blocks: new Map(),
		centers: new Map(),
		diagram,
		levels: new Map(structure.groups.map((level) => [level.group.id, level])),
		reach: new Map(stubReach),
		sizes: new Map(minimumSizes),
		slack,
		structure,
		stubReach,
		turned:
			arrangement.groupsAcross && !zoned
				? new Set(structure.groups.map((level) => level.group.id))
				: new Set(),
		vertical,
		zoned,
	};
	for (const level of structure.groups)
		if (!structure.parentOf.has(level.group.id)) layOutLevel(placement, level);
	const topWrap = arrangement.zoneWraps?.get(TOP_LEVEL) ?? NO_WRAP;
	const top = positionNodes(
		structure.top,
		diagram.layout.direction,
		placement.sizes,
		placement.reach,
		{ ...arrangement, wrap: topWrap },
		placement.centers,
	);
	const boxes = new Map<string, Box>();
	const units = placeUnits(placement, top, boxes);
	alignUnits(structure, units, vertical, topWrap.bandOf, topWrap.rise);
	for (const [unitId, unit] of units) {
		if (unit.frame) boxes.set(unitId.slice(GROUP_UNIT_PREFIX.length), unit.frame);
		for (const [id, box] of unit.nested ?? []) boxes.set(id, box);
	}
	const nodes = [...units.values()].flatMap((unit) => unit.nodes);
	const order = nodeOrderMap(diagram.nodes);
	nodes.sort((left, right) => order.get(left.nodeId)! - order.get(right.nodeId)!);
	return {
		groups: {
			across: placement.turned,
			composites: structure.composites,
			frames: groupFrames(placement, boxes),
			groupOf: structure.groupOf,
			parentOf: structure.parentOf,
			zoned,
		},
		nodes,
	};
}

function layOutLevel(placement: GroupedPlacement, level: GroupLevel): void {
	const { arrangement, centers, diagram, reach, sizes, turned, vertical, zoned } = placement;
	const { flow, children, group } = level;
	for (const child of children) layOutLevel(placement, placement.levels.get(child)!);
	const direction = turned.has(group.id)
		? ACROSS_DIRECTION[diagram.layout.direction]
		: diagram.layout.direction;
	const nodes = positionNodes(
		flow,
		direction,
		sizes,
		reach,
		{
			...PLAIN_ARRANGEMENT,
			reorder: arrangement.reorder,
			wrap: arrangement.zoneWraps?.get(group.id) ?? NO_WRAP,
		},
		centers,
	);
	const block = groupBlock(placement, level, nodes);
	placement.blocks.set(group.id, block);
	const unit = groupUnitId(group.id);
	sizes.set(unit, { width: block.width, height: block.height + placement.band });
	if (zoned)
		centers.set(
			unit,
			vertical
				? (block.padding.left - block.padding.right) / 2
				: (block.padding.top - block.padding.bottom) / 2,
		);
	blockReach(placement, block, nodes);
}

function groupBlock(
	placement: GroupedPlacement,
	{ crossing, group }: GroupLevel,
	nodes: NodeSceneElement[],
): GroupBlock {
	const { reach, slack, structure, stubReach, vertical, zoned } = placement;
	const content = boundsOf(nodes);
	const inset = (node: NodeSceneElement, side: ConnectionEdge) =>
		side === "top"
			? node.y - content.y
			: side === "bottom"
				? content.y + content.height - node.y - node.height
				: side === "left"
					? node.x - content.x
					: content.x + content.width - node.x - node.width;
	// The frame holds its members' stubs with a lane to spare, so a group's own
	// edges can turn inside it.
	const pad = (side: ConnectionEdge) =>
		Math.max(
			zoned ? ZONE_PADDING : GROUP_PADDING,
			...nodes.map(
				(node) => (reach.get(portKey(node.nodeId, side)) ?? 0) - inset(node, side) + PORT_SPACING,
			),
		) + (slack.get(group.id) ?? 0);
	const labelWidth = canvasFrameNameWidth(group.label);
	const nameEnd = zoned
		? ZONE_LABEL_INSET +
			canvasGroupIconRun(groupIcon(group)) +
			labelWidth +
			CANVAS_FRAME_NAME.clearance
		: labelWidth + 2 * CANVAS_FRAME_NAME.clearance;
	const ports = nodes
		.filter((node) => crossing.has(node.nodeId) && inset(node, "top") <= AXIS_ALIGNED_EPSILON)
		.map((node) => node.x - content.x + node.width / 2 - 2 * PORT_SPACING);
	const padding = {
		top: pad("top") + (zoned ? ZONE_HEADER : 0),
		bottom: pad("bottom"),
		right: pad("right"),
		left:
			vertical && ports.length > 0
				? Math.max(pad("left"), nameEnd + PORT_SPACING - Math.min(...ports))
				: pad("left"),
	};
	return {
		content,
		group,
		height: content.height + padding.top + padding.bottom,
		nodes,
		padding,
		width: Math.max(
			content.width + padding.left + padding.right,
			zoned ? nameEnd + ZONE_LABEL_INSET : labelWidth + 2 * CANVAS_FRAME_NAME.clearance + 16,
			(stubReach.get(portKey(group.id, "top")) ?? 0) > 0 && structure.composites.has(group.id)
				? labelWidth +
						2 * CANVAS_FRAME_NAME.clearance +
						2 * PORT_SPACING +
						PORT_PADDING +
						structure.crossEdges.filter(
							(edge) => edge.source === group.id || edge.target === group.id,
						).length *
							ARRIVAL_SPACING
				: 0,
		),
	};
}

function blockReach(
	placement: GroupedPlacement,
	block: GroupBlock,
	nodes: readonly NodeSceneElement[],
): void {
	const { band, reach, structure, stubReach } = placement;
	const { group } = block;
	const unit = groupUnitId(group.id);
	const spare = (block.width - block.content.width - block.padding.left - block.padding.right) / 2;
	const margin = (node: NodeSceneElement, side: ConnectionEdge) =>
		side === "top"
			? node.y - block.content.y + block.padding.top + band
			: side === "bottom"
				? block.content.y + block.content.height - node.y - node.height + block.padding.bottom
				: side === "left"
					? node.x - block.content.x + block.padding.left + spare
					: block.content.x +
						block.content.width -
						node.x -
						node.width +
						block.padding.right +
						spare;
	for (const side of ["top", "right", "bottom", "left"] as const) {
		const own = structure.composites.has(group.id)
			? (stubReach.get(portKey(group.id, side)) ?? 0) - (side === "top" ? band : 0)
			: 0;
		const beyond = Math.max(
			0,
			own,
			...nodes.map((node) => (reach.get(portKey(node.nodeId, side)) ?? 0) - margin(node, side)),
		);
		if (beyond > 0) reach.set(portKey(unit, side), beyond);
	}
}

function placeBlock(
	placement: GroupedPlacement,
	boxes: Map<string, Box>,
	groupId: string,
	unit: Box,
	placed: NodeSceneElement[],
): Box {
	const { band } = placement;
	const block = placement.blocks.get(groupId)!;
	const frame = {
		x: unit.x,
		y: unit.y + band,
		width: unit.width,
		height: unit.height - band,
	};
	boxes.set(groupId, frame);
	const dx =
		frame.x +
		block.padding.left +
		(frame.width - block.content.width - block.padding.left - block.padding.right) / 2 -
		block.content.x;
	const dy =
		frame.y +
		block.padding.top +
		(frame.height - block.content.height - block.padding.top - block.padding.bottom) / 2 -
		block.content.y;
	for (const node of block.nodes) {
		const moved = { ...node, x: node.x + dx, y: node.y + dy };
		if (node.nodeId.startsWith(GROUP_UNIT_PREFIX))
			placeBlock(placement, boxes, node.nodeId.slice(GROUP_UNIT_PREFIX.length), moved, placed);
		else placed.push(moved);
	}
	return frame;
}

function placeUnits(
	placement: GroupedPlacement,
	top: readonly NodeSceneElement[],
	boxes: Map<string, Box>,
): Map<string, PlacedUnit> {
	const { structure } = placement;
	const units = new Map<string, PlacedUnit>();
	for (const shape of top) {
		if (!shape.nodeId.startsWith(GROUP_UNIT_PREFIX)) units.set(shape.nodeId, { nodes: [shape] });
	}
	for (const level of structure.groups) {
		if (structure.parentOf.has(level.group.id)) continue;
		const unitId = groupUnitId(level.group.id);
		const unit = top.find((shape) => shape.nodeId === unitId)!;
		const nodes: NodeSceneElement[] = [];
		const frame = placeBlock(placement, boxes, level.group.id, unit, nodes);
		const nested = structure.groups.flatMap(({ group }) =>
			group.id !== level.group.id && groupRoot(structure, group.id) === level.group.id
				? [group.id]
				: [],
		);
		units.set(unitId, {
			frame,
			...(nested.length > 0
				? { nested: new Map(nested.map((id) => [id, boxes.get(id)!] as const)) }
				: {}),
			nodes,
		});
	}
	return units;
}

function groupFrames(placement: GroupedPlacement, boxes: ReadonlyMap<string, Box>): GroupFrame[] {
	const { structure, zoned } = placement;
	const depth = (id: string) => groupRoots(structure, id).length;
	return (
		zoned
			? [...structure.groups].sort((left, right) => depth(left.group.id) - depth(right.group.id))
			: structure.groups
	).map(({ group }): GroupFrame => {
		const box = boxes.get(group.id)!;
		const icon = groupIcon(group);
		const logo = !zoned && icon ? canvasGroupIconBox({ type: "frame", ...box, icon }) : undefined;
		return {
			box,
			elementId: `group:${group.id}`,
			...(icon ? { icon } : {}),
			id: group.id,
			...(zoned && group.kind !== undefined ? { kind: group.kind } : {}),
			label: group.label,
			labelBox: zoned
				? zoneLabelBox(box, group.label, icon)
				: canvasFrameNameBox({ ...box, name: group.label }),
			...(logo ? { logoBox: padBox(logo, CANVAS_FRAME_NAME.clearance) } : {}),
		};
	});
}

interface UnitAlignment {
	readonly structure: GroupStructure;
	readonly units: Map<string, PlacedUnit>;
	readonly vertical: boolean;
	readonly bandOf: ReadonlyMap<string, number>;
	readonly ranks: ReadonlyMap<number, string[]>;
	readonly across: "x" | "y";
	readonly size: "width" | "height";
}

/**
 * Line a group's flow up with its neighbors: a member sits off its block's
 * center, so a centered block would make the edge between them jog. Starting
 * from the broadest rank, each unit alone in its rank moves across the flow
 * until the edge from the rank before it (or, before the broadest rank, to the
 * rank after it) runs straight. A unit alone in its rank cannot meet another.
 */
function alignUnits(
	structure: GroupStructure,
	units: Map<string, PlacedUnit>,
	vertical: boolean,
	bandOf: ReadonlyMap<string, number> = new Map(),
	rise = false,
): void {
	const { top } = structure;
	const rankOf = top.order.ranks;
	const ranks = new Map<number, string[]>();
	for (const node of top.nodes) {
		const rank = rankOf.get(node.id) ?? 0;
		ranks.set(rank, [...(ranks.get(rank) ?? []), node.id]);
	}
	const alignment: UnitAlignment = {
		across: vertical ? "x" : "y",
		bandOf,
		ranks,
		size: vertical ? "width" : "height",
		structure,
		units,
		vertical,
	};
	const bandCount = Math.max(0, ...bandOf.values()) + 1;
	const bandGaps = Array.from({ length: bandCount }, (_, band) =>
		band === 0 ? 0 : bandExtent(alignment, band).start - bandExtent(alignment, band - 1).end,
	);
	const order = [...ranks.keys()].sort((a, b) => a - b);
	const anchor = order.reduce((best, rank) =>
		rankBreadth(alignment, rank) > rankBreadth(alignment, best) ? rank : best,
	);
	for (const rank of order.filter((rank) => rank > anchor)) {
		alignToNeighbor(alignment, rank, rank - 1, true);
		gatherRank(alignment, rank);
	}
	for (const rank of order.filter((rank) => rank < anchor).reverse()) {
		alignToNeighbor(alignment, rank, rank + 1, false);
		gatherRank(alignment, rank);
	}
	for (let band = 1; band < bandCount; band += 1) {
		const delta =
			(rise ? skyline(alignment, band) : bandExtent(alignment, band - 1).end) +
			bandGaps[band]! -
			bandExtent(alignment, band).start;
		for (const [id] of units) if ((bandOf.get(id) ?? 0) === band) shiftUnit(alignment, id, delta);
	}
}

function unitBoxesOf({ bandOf, units }: UnitAlignment, band: number): Box[] {
	return [...units]
		.filter(([id]) => (bandOf.get(id) ?? 0) === band)
		.map(([, unit]) => unit.frame ?? unit.nodes[0]!);
}

function bandExtent(alignment: UnitAlignment, band: number): { start: number; end: number } {
	const { across, size } = alignment;
	const boxes = unitBoxesOf(alignment, band);
	return {
		start: Math.min(...boxes.map((box) => box[across])),
		end: Math.max(...boxes.map((box) => box[across] + box[size])),
	};
}

function skyline(alignment: UnitAlignment, band: number): number {
	const { across, size, vertical } = alignment;
	const [along, length] = vertical ? (["y", "height"] as const) : (["x", "width"] as const);
	const own = unitBoxesOf(alignment, band);
	const [low, high] = [
		Math.min(...own.map((box) => box[along])),
		Math.max(...own.map((box) => box[along] + box[length])),
	];
	const above = Array.from({ length: band }, (_, before) => unitBoxesOf(alignment, before))
		.flat()
		.filter((box) => box[along] < high && box[along] + box[length] > low);
	return above.length > 0
		? Math.max(...above.map((box) => box[across] + box[size]))
		: bandExtent(alignment, band - 1).end;
}

function rankBreadth({ ranks, size, units }: UnitAlignment, rank: number): number {
	return (ranks.get(rank) ?? []).reduce((sum, id) => {
		const unit = units.get(id)!;
		return sum + (unit.frame ?? unit.nodes[0]!)[size];
	}, 0);
}

function unitMiddle({ across, size, structure, units }: UnitAlignment, id: string): number {
	const box = structure.composites.has(id)
		? units.get(groupUnitId(id))!.frame!
		: [...units.values()].flatMap((unit) => unit.nodes).find((node) => node.nodeId === id)!;
	return box[across] + box[size] / 2;
}

function shiftUnit({ across, units }: UnitAlignment, id: string, delta: number): void {
	const unit = units.get(id)!;
	unit.nodes = unit.nodes.map((node) => ({ ...node, [across]: node[across] + delta }));
	if (unit.frame) unit.frame = { ...unit.frame, [across]: unit.frame[across] + delta };
	for (const [nested, box] of unit.nested ?? [])
		unit.nested!.set(nested, { ...box, [across]: box[across] + delta });
}

function bandOfRank({ bandOf, ranks }: UnitAlignment, rank: number): number {
	return bandOf.get(ranks.get(rank)?.[0] ?? "") ?? 0;
}

function alignToNeighbor(
	alignment: UnitAlignment,
	rank: number,
	neighbor: number,
	forward: boolean,
): void {
	const { ranks, structure } = alignment;
	const { crossEdges, top } = structure;
	const [id] = ranks.get(rank) ?? [];
	if (!id || ranks.get(rank)!.length !== 1) return;
	if (bandOfRank(alignment, rank) !== bandOfRank(alignment, neighbor)) return;
	const edge = flowEdges(top).find(
		(candidate) =>
			!top.feedback.has(candidate.id) &&
			(forward ? candidate.target : candidate.source) === id &&
			top.order.ranks.get(forward ? candidate.source : candidate.target) === neighbor,
	);
	if (!edge) return;
	// The real edge joins members, not their blocks.
	const real = crossEdges[flowEdges(top).indexOf(edge)]!;
	const [mine, theirs] = forward ? [real.target, real.source] : [real.source, real.target];
	shiftUnit(alignment, id, unitMiddle(alignment, theirs) - unitMiddle(alignment, mine));
}

// Zones gather a rank of several units under the members they join: each
// unit in order of where its edges land, a loop back into a zone pulling
// twice as hard so it stays short, and the rank centered on them all.
function gatherRank(alignment: UnitAlignment, rank: number): void {
	const { across, ranks, size, structure, units } = alignment;
	const { crossEdges, top } = structure;
	const ids = ranks.get(rank)!;
	if (!structure.zoned || ids.length < 2) return;
	const box = (id: string) => units.get(id)!.frame ?? units.get(id)!.nodes[0]!;
	const pulls = new Map(
		ids.map((id) => [
			id,
			flowEdges(top).flatMap((edge, index) => {
				const real = crossEdges[index]!;
				const [mine, theirs] =
					edge.source === id ? [real.source, real.target] : [real.target, real.source];
				if (
					(edge.source !== id && edge.target !== id) ||
					ids.includes(edge.source === id ? edge.target : edge.source)
				)
					return [];
				void mine;
				const at = unitMiddle(alignment, theirs);
				return top.feedback.has(edge.id) && edge.source === id ? [at, at] : [at];
			}),
		]),
	);
	const placed = [...ids].sort((a, b) => box(a)[across] - box(b)[across]);
	const mean = (values: readonly number[]) =>
		values.reduce((sum, value) => sum + value, 0) / values.length;
	const keyOf = (id: string) =>
		pulls.get(id)!.length > 0 ? mean(pulls.get(id)!) : box(id)[across] + box(id)[size] / 2;
	const wanted = [...placed].sort((a, b) => keyOf(a) - keyOf(b));
	const gaps = placed.slice(1).map((id, index) => {
		const previous = box(placed[index]!);
		return box(id)[across] - previous[across] - previous[size];
	});
	const all = ids.flatMap((id) => pulls.get(id)!);
	const span =
		wanted.reduce((sum, id) => sum + box(id)[size], 0) + gaps.reduce((sum, gap) => sum + gap, 0);
	let at = all.length > 0 ? mean(all) - span / 2 : box(placed[0]!)[across];
	for (const [index, id] of wanted.entries()) {
		shiftUnit(alignment, id, at - box(id)[across]);
		at += box(id)[size] + (gaps[index] ?? 0);
	}
}
