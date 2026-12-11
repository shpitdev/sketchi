import { type CanvasPoint, type CanvasShapeElement } from "@sketchi/drawing";
import { boxesOverlap, boxWithin, padBox } from "../branch-label-geometry";
import { boundsOf, groupChain, insideBox, ZONE_HEADER } from "../containers";
import {
	type Box,
	type DiagramLayout,
	type GroupFrame,
	type GroupLayout,
	type LaneLayout,
	type PositionedLayout,
} from "../layout-types";
import { center, ROUTE_STUB_LENGTH } from "../port-geometry";

const STEP_CLEARANCE = 2 * ROUTE_STUB_LENGTH;
const CONTAINER_PADDING = 24;

type Pins = ReadonlyMap<string, CanvasPoint>;
type Axis = "x" | "y";

function translate<T extends Box>(box: T, { x, y }: CanvasPoint): T {
	return { ...box, x: box.x + x, y: box.y + y };
}

function offset(from: CanvasPoint, to: CanvasPoint): CanvasPoint {
	return { x: to.x - from.x, y: to.y - from.y };
}

function nearestClearBox(box: Box, obstacles: readonly Box[], axis?: Axis): Box {
	const candidates = obstacles.flatMap((obstacle) => [
		...(axis === "y"
			? []
			: [obstacle.x - box.width, obstacle.x + obstacle.width].map((x) => ({ ...box, x }))),
		...(axis === "x"
			? []
			: [obstacle.y - box.height, obstacle.y + obstacle.height].map((y) => ({ ...box, y }))),
	]);
	let best = box;
	let distance = Infinity;
	for (const candidate of candidates) {
		const travel = Math.abs(box.x - candidate.x) + Math.abs(box.y - candidate.y);
		if (travel >= distance || obstacles.some((obstacle) => boxesOverlap(candidate, obstacle)))
			continue;
		best = candidate;
		distance = travel;
	}
	return best;
}

interface PackingBox {
	readonly box: Box;
	readonly fixed: boolean;
}

function pack<T extends PackingBox>(
	units: readonly T[],
	clearance: number,
	axis?: Axis,
): { unit: T; shift: CanvasPoint }[] {
	const fixed = units.filter((unit) => unit.fixed).map((unit) => padBox(unit.box, clearance));
	const kept: Box[] = [];
	const displaced = new Set<T>();
	for (const unit of units) {
		if (unit.fixed) continue;
		if (
			fixed.some((box) => boxesOverlap(unit.box, box)) ||
			kept.some((box) => boxesOverlap(unit.box, box))
		)
			displaced.add(unit);
		else kept.push(unit.box);
	}
	const obstacles = [...fixed, ...kept.map((box) => padBox(box, clearance))];
	return units.map((unit) => {
		if (!displaced.has(unit)) return { unit, shift: { x: 0, y: 0 } };
		const placed = nearestClearBox(unit.box, obstacles, axis);
		obstacles.push(padBox(placed, clearance));
		return { unit, shift: offset(unit.box, placed) };
	});
}

function packSteps(
	nodes: readonly CanvasShapeElement[],
	pins: Pins,
	axis?: Axis,
): CanvasShapeElement[] {
	const units = nodes.map((node) => {
		const pin = pins.get(node.nodeId);
		return { box: pin ? { ...node, ...pin } : node, fixed: pin !== undefined };
	});
	return pack(units, STEP_CLEARANCE, axis).map(({ unit, shift }) => translate(unit.box, shift));
}

function translateFrame(frame: GroupFrame, shift: CanvasPoint): GroupFrame {
	return {
		...frame,
		box: translate(frame.box, shift),
		labelBox: translate(frame.labelBox, shift),
		...(frame.logoBox ? { logoBox: translate(frame.logoBox, shift) } : {}),
	};
}

interface GroupUnit extends PackingBox {
	readonly nodes: readonly CanvasShapeElement[];
	readonly frames: readonly GroupFrame[];
}

function packGroups(
	groups: GroupLayout,
	automatic: readonly CanvasShapeElement[],
	pins: Pins,
): PositionedLayout {
	const anchors = new Map<string, CanvasPoint>();
	for (const node of automatic) {
		const pin = pins.get(node.nodeId);
		if (!pin) continue;
		for (const id of groupChain(groups, groups.groupOf.get(node.nodeId)))
			if (!anchors.has(id)) anchors.set(id, offset(node, pin));
	}

	const packLevel = (parent: string | undefined, inheritedShift: CanvasPoint) => {
		const units: GroupUnit[] = automatic
			.filter((node) => groups.groupOf.get(node.nodeId) === parent)
			.map((node) => {
				const pin = pins.get(node.nodeId);
				const box = pin ? { ...node, ...pin } : translate(node, inheritedShift);
				return { box, fixed: pin !== undefined, nodes: [box], frames: [] };
			});
		for (const frame of groups.frames) {
			if (groups.parentOf.get(frame.id) !== parent) continue;
			const anchor = anchors.get(frame.id);
			const shift = anchor ?? inheritedShift;
			const children = packLevel(frame.id, shift);
			const original = translateFrame(frame, shift);
			const header = groups.zoned ? ZONE_HEADER : 0;
			const body = {
				...original.box,
				y: original.box.y + header,
				height: original.box.height - header,
			};
			const box = boundsOf([
				original.box,
				...children
					.filter((child) => !boxWithin(child.box, body))
					.map(({ box }) => {
						const padded = padBox(box, CONTAINER_PADDING);
						return { ...padded, y: padded.y - header, height: padded.height + header };
					}),
			]);
			const fitted = { ...translateFrame(original, offset(original.box, box)), box };
			units.push({
				box: boundsOf([box, fitted.labelBox, ...(fitted.logoBox ? [fitted.logoBox] : [])]),
				fixed: anchor !== undefined,
				nodes: children.flatMap((child) => child.nodes),
				frames: [fitted, ...children.flatMap((child) => child.frames)],
			});
		}
		return pack(units, STEP_CLEARANCE).map(({ unit, shift }): GroupUnit => ({
			...unit,
			box: translate(unit.box, shift),
			nodes: unit.nodes.map((node) => translate(node, shift)),
			frames: unit.frames.map((frame) => translateFrame(frame, shift)),
		}));
	};

	const placed = packLevel(undefined, { x: 0, y: 0 });
	const nodes = new Map(placed.flatMap((unit) => unit.nodes).map((node) => [node.nodeId, node]));
	const frames = new Map(placed.flatMap((unit) => unit.frames).map((frame) => [frame.id, frame]));
	return {
		nodes: automatic.map((node) => nodes.get(node.nodeId)!),
		groups: { ...groups, frames: groups.frames.map((frame) => frames.get(frame.id)!) },
	};
}

function packLanes(
	lanes: LaneLayout,
	automatic: readonly CanvasShapeElement[],
	pins: Pins,
	origin: CanvasPoint,
): PositionedLayout {
	const [along, depth] = lanes.vertical ? (["y", "height"] as const) : (["x", "width"] as const);
	const [across, breadth] = lanes.vertical ? (["x", "width"] as const) : (["y", "height"] as const);
	const base = lanes.frames.filter((frame) => frame.pool === 0);
	const laneBoxes = base.map((frame) => {
		const members = automatic.filter((node) => lanes.laneOf.get(node.nodeId) === frame.id);
		const pinned = members.flatMap((node) => {
			const pin = pins.get(node.nodeId);
			return pin ? [{ ...node, ...pin }] : [];
		});
		const minimum = pinned.length ? padBox(boundsOf(pinned), CONTAINER_PADDING) : undefined;
		const size = Math.max(
			frame.box[breadth],
			minimum?.[breadth] ?? 0,
			...members.map((node) => node[breadth] + 2 * CONTAINER_PADDING),
		);
		const preferred = frame.box[across] + origin[across];
		const start = minimum
			? Math.min(minimum[across], Math.max(preferred, minimum[across] + minimum[breadth] - size))
			: preferred;
		return {
			frame,
			members,
			fixed: minimum !== undefined,
			box: lanes.vertical
				? { x: start, width: size, y: 0, height: 1 }
				: { y: start, height: size, x: 0, width: 1 },
		};
	});
	const placed = pack(laneBoxes, 0, across)
		.map(({ unit, shift }) => ({ ...unit, box: translate(unit.box, shift) }))
		.sort((a, b) => a.box[across] - b.box[across]);
	const poolStride = Math.max(...lanes.pools.map((pool) => pool[depth])) + STEP_CLEARANCE;
	const steps = placed.flatMap(({ frame, box, members }) =>
		packSteps(
			members.map((node) => {
				const previous =
					lanes.frames.find(
						(band) => band.id === frame.id && insideBox(center(node), translate(band.box, origin)),
					) ?? frame;
				const within = node[across] - previous.box[across] - origin[across];
				return {
					...node,
					[across]:
						box[across] +
						Math.max(
							CONTAINER_PADDING,
							Math.min(within, box[breadth] - node[breadth] - CONTAINER_PADDING),
						),
					[along]: node[along] + previous.pool * poolStride,
				};
			}),
			pins,
			along,
		),
	);
	const extent = padBox(boundsOf(steps), CONTAINER_PADDING);
	const headerDepth = base[0]!.header[depth];
	const frames = placed.map(({ frame, box }, index) => {
		const next = placed[index + 1];
		const acrossSize = Math.max(box[breadth], next ? next.box[across] - box[across] : 0);
		const band = {
			...box,
			[breadth]: acrossSize,
			[along]: extent[along] - headerDepth,
			[depth]: extent[depth] + headerDepth,
		};
		return { ...frame, box: band, header: { ...band, [depth]: headerDepth } };
	});
	const pool = boundsOf(frames.map((frame) => frame.box));
	const byId = new Map(steps.map((node) => [node.nodeId, node]));
	return {
		nodes: automatic.map((node) => byId.get(node.nodeId)!),
		lanes: { ...lanes, frames, pools: [pool], pool, continuations: new Set() },
	};
}

export function positionPinnedNodes(
	layout: DiagramLayout,
	pins: Pins,
	origin: CanvasPoint,
): PositionedLayout {
	const automatic = layout.nodeShapes.map((node) => translate(node, origin));
	if (layout.lanes) return packLanes(layout.lanes, automatic, pins, origin);
	if (layout.groups)
		return packGroups(
			{
				...layout.groups,
				frames: layout.groups.frames.map((frame) => translateFrame(frame, origin)),
			},
			automatic,
			pins,
		);
	return { nodes: packSteps(automatic, pins) };
}
