import { type CanvasPoint, type CanvasShapeElement } from "@sketchi/drawing";
import { boxesOverlap, boxWithin, padBox } from "../branch-label-geometry";
import { boundsOf, insideBox, ZONE_HEADER } from "../containers";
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

function nudge<T extends Box>(box: T, { x, y }: CanvasPoint): T {
	return { ...box, x: box.x + x, y: box.y + y };
}

function nearestClearPosition(
	node: CanvasShapeElement,
	obstacles: readonly Box[],
): CanvasShapeElement {
	const candidates = obstacles.flatMap((box) => [
		{ x: box.x - node.width, y: node.y },
		{ x: box.x + box.width, y: node.y },
		{ x: node.x, y: box.y - node.height },
		{ x: node.x, y: box.y + box.height },
	]);
	let best = node;
	let distance = Infinity;
	for (const position of candidates) {
		const candidate = { ...node, ...position };
		const travel = Math.abs(node.x - candidate.x) + Math.abs(node.y - candidate.y);
		if (travel >= distance || obstacles.some((box) => boxesOverlap(candidate, box))) continue;
		best = candidate;
		distance = travel;
	}
	return best;
}

function placeAroundPins(
	automatic: readonly CanvasShapeElement[],
	pins: ReadonlyMap<string, CanvasPoint>,
): CanvasShapeElement[] {
	const nodes = new Map<string, CanvasShapeElement>();
	for (const node of automatic) {
		const position = pins.get(node.nodeId);
		if (position) nodes.set(node.nodeId, { ...node, ...position });
	}
	const pinnedBoxes = [...nodes.values()].map((node) => padBox(node, STEP_CLEARANCE));
	const kept: CanvasShapeElement[] = [];
	const displaced: CanvasShapeElement[] = [];
	for (const node of automatic) {
		if (pins.has(node.nodeId)) continue;
		if (
			pinnedBoxes.some((box) => boxesOverlap(node, box)) ||
			kept.some((box) => boxesOverlap(node, box))
		)
			displaced.push(node);
		else {
			nodes.set(node.nodeId, node);
			kept.push(node);
		}
	}
	const obstacles = [...pinnedBoxes, ...kept.map((node) => padBox(node, STEP_CLEARANCE))];
	for (const node of displaced) {
		const placed = nearestClearPosition(node, obstacles);
		nodes.set(node.nodeId, placed);
		obstacles.push(padBox(placed, STEP_CLEARANCE));
	}
	return automatic.map((node) => nodes.get(node.nodeId)!);
}

function fitGroups(
	groups: GroupLayout,
	nodes: readonly CanvasShapeElement[],
	origin: CanvasPoint,
): GroupLayout {
	const fitted = new Map<string, GroupFrame>();
	const fit = (frame: GroupFrame): GroupFrame => {
		const ready = fitted.get(frame.id);
		if (ready) return ready;
		const original = nudge(frame.box, origin);
		const members = nodes.filter((node) => groups.groupOf.get(node.nodeId) === frame.id);
		const children = groups.frames
			.filter((child) => groups.parentOf.get(child.id) === frame.id)
			.map((child) => fit(child).box);
		const header = groups.zoned ? ZONE_HEADER : 0;
		const body = { ...original, y: original.y + header, height: original.height - header };
		const outside = [...members, ...children].filter((member) => !boxWithin(member, body));
		const box = boundsOf([
			original,
			...outside.map((member) => {
				const padded = padBox(member, CONTAINER_PADDING);
				return { ...padded, y: padded.y - header, height: padded.height + header };
			}),
		]);
		const shift = { x: box.x - frame.box.x, y: box.y - frame.box.y };
		const next = {
			...frame,
			box,
			labelBox: nudge(frame.labelBox, shift),
			...(frame.logoBox ? { logoBox: nudge(frame.logoBox, shift) } : {}),
		};
		fitted.set(frame.id, next);
		return next;
	};
	return { ...groups, frames: groups.frames.map(fit) };
}

function fitLanes(
	lanes: LaneLayout,
	automatic: readonly CanvasShapeElement[],
	nodes: readonly CanvasShapeElement[],
	origin: CanvasPoint,
): LaneLayout {
	const [along, depth] = lanes.vertical ? (["y", "height"] as const) : (["x", "width"] as const);
	const [across, breadth] = lanes.vertical ? (["x", "width"] as const) : (["y", "height"] as const);
	const old = new Map(automatic.map((node) => [node.nodeId, node]));
	const frames = lanes.frames.map((frame) => {
		const band = nudge(frame.box, origin);
		const headerDepth = frame.header[depth];
		const body = {
			...band,
			[along]: band[along] + headerDepth,
			[depth]: band[depth] - headerDepth,
		};
		const outside = nodes.filter(
			(node) =>
				lanes.laneOf.get(node.nodeId) === frame.id &&
				insideBox(center(old.get(node.nodeId)!), band) &&
				!boxWithin(node, body),
		);
		const fitted = boundsOf([body, ...outside.map((node) => padBox(node, CONTAINER_PADDING))]);
		const box = {
			...fitted,
			[along]: fitted[along] - headerDepth,
			[depth]: fitted[depth] + headerDepth,
		};
		const header = {
			...frame.header,
			[along]: box[along],
			[across]: box[across],
			[breadth]: box[breadth],
		};
		return { ...frame, box, header };
	});
	const pools = lanes.pools.map((_, index) =>
		boundsOf(frames.filter((frame) => frame.pool === index).map((frame) => frame.box)),
	);
	return { ...lanes, frames, pools, pool: boundsOf(pools), continuations: new Set() };
}

export function positionPinnedNodes(
	layout: DiagramLayout,
	pins: ReadonlyMap<string, CanvasPoint>,
	origin: CanvasPoint,
): PositionedLayout {
	const automatic = layout.nodeShapes.map((node) => nudge(node, origin));
	const nodes = placeAroundPins(automatic, pins);
	return {
		nodes,
		...(layout.groups ? { groups: fitGroups(layout.groups, nodes, origin) } : {}),
		...(layout.lanes ? { lanes: fitLanes(layout.lanes, automatic, nodes, origin) } : {}),
	};
}
