import { type Mindmap, type MindmapTopic } from "./document";
import {
	boundLabelWidth,
	canvasBoundTextBox,
	clearanceBelow,
	cubicConnectorPoints,
	type EdgeBox,
	estimateTextWidth,
	balancedWrapToWidth,
	type CanvasPoint as ScenePoint,
} from "@sketchi/drawing";

const DEPTH_STYLES = [
	{ fontSize: 20, textWidth: 160, padX: 0, padY: 0 },
	{ fontSize: 16, textWidth: 180, padX: 16, padY: 11 },
	{ fontSize: 14, textWidth: 150, padX: 12, padY: 9 },
] as const;
const LINE_HEIGHT = 1.35;
const ROOT_INSET = { x: 18, y: 10 };
const ROOT_GAP = 72;
const CHILD_GAP = 44;
const FAN_SLOPE = 0.08;
const FAN_RUN = 40;
const BRANCH_MARGIN = 28;
const SUBTREE_MARGIN = 14;
const SIBLING_MARGIN = 8;
/** Boxes this close side by side still count as stacked, so diagonal neighbors keep clear too. */
const SIDE_SLACK = 8;
const FOLD_PORT = 20;
const FOLD_RUN = 28;
const FOLD_GAP = 12;
const PADDING = 40;
/** Hosted PNGs frame the drawing this tightly, so aspect is measured there. */
const EXPORT_PADDING = 20;
const TARGET_ASPECT = 1.8;
const MAX_SPREAD = 120;
const MAX_ASPECT = 2.4;
const ARC_PULL = 0.6;
const CURVE_REACH = 0.5;
const ROOT_REACH = 0.4;

interface Topic {
	readonly id: string;
	readonly depth: number;
	readonly text: string;
	readonly fontSize: number;
	readonly width: number;
	readonly height: number;
	readonly children: readonly Topic[];
}

type Box = EdgeBox;

interface Place {
	readonly x: number;
	readonly y: number;
}

interface Block {
	readonly boxes: readonly Box[];
	readonly places: ReadonlyMap<string, Place>;
	readonly folded: ReadonlySet<string>;
	readonly top: number;
	readonly bottom: number;
	readonly outer: number;
}

interface Band {
	readonly block: Block;
	readonly side: 1 | -1;
	readonly y: number;
	readonly inner: number;
}

interface PlacedTopic {
	readonly topic: Topic;
	readonly parent: PlacedTopic | undefined;
	readonly branch: number;
	readonly side: 1 | -1;
	readonly folded: boolean;
	readonly x: number;
	readonly y: number;
}

function level(depth: number) {
	return DEPTH_STYLES[Math.min(depth, DEPTH_STYLES.length - 1)]!;
}

/** The central topic is an ellipse whose inscribed text box, as Excalidraw computes it, holds the label. */
function rootSize(textWidth: number, textHeight: number): { width: number; height: number } {
	let width = Math.ceil((textWidth + 2 * ROOT_INSET.x) * Math.SQRT2);
	let height = Math.ceil((textHeight + 2 * ROOT_INSET.y) * Math.SQRT2);
	while (canvasBoundTextBox({ shape: "ellipse", width, height }).width < textWidth + ROOT_INSET.x)
		width += 1;
	while (canvasBoundTextBox({ shape: "ellipse", width, height }).height < textHeight + ROOT_INSET.y)
		height += 1;
	return { width, height };
}

function measureTopics(document: Mindmap): Topic {
	const build = (node: MindmapTopic, depth: number, path: readonly number[]): Topic => {
		const { fontSize, textWidth, padX, padY } = level(depth);
		const text = balancedWrapToWidth(node.label, textWidth, fontSize);
		const width = Math.ceil(
			Math.max(estimateTextWidth(text, fontSize), boundLabelWidth(text, fontSize, textWidth)),
		);
		const height = Math.ceil(text.split("\n").length * fontSize * LINE_HEIGHT);
		const size =
			depth === 0
				? rootSize(width, height)
				: { width: width + 2 * padX, height: height + 2 * padY };
		return {
			id: `topic-${path.join("-")}`,
			depth,
			text,
			fontSize,
			...size,
			children: (node.children ?? []).map((child, index) =>
				build(child, depth + 1, [...path, index]),
			),
		};
	};
	return build(document.root, 0, [0]);
}

function shifted(box: Box, dx: number, dy: number): Box {
	return { x0: box.x0 + dx, x1: box.x1 + dx, y0: box.y0 + dy, y1: box.y1 + dy };
}

function finish(
	boxes: readonly Box[],
	places: ReadonlyMap<string, Place>,
	folded: ReadonlySet<string>,
): Block {
	return {
		boxes,
		places,
		folded,
		top: Math.min(...boxes.map((box) => box.y0)),
		bottom: Math.max(...boxes.map((box) => box.y1)),
		outer: Math.max(...boxes.map((box) => box.x1)),
	};
}

function layoutBlock(topic: Topic, foldDepth: number): Block {
	const node: Box = { x0: 0, x1: topic.width, y0: -topic.height / 2, y1: topic.height / 2 };
	if (topic.children.length === 0)
		return finish([node], new Map([[topic.id, { x: 0, y: 0 }]]), new Set());
	const fold = topic.depth >= foldDepth;
	const margin = topic.depth <= 1 ? SUBTREE_MARGIN : SIBLING_MARGIN;
	const blocks = topic.children.map((child) => layoutBlock(child, foldDepth));
	const childX = fold ? FOLD_PORT + FOLD_RUN : 0;
	const placed: Box[] = fold ? [node] : [];
	const offsets: number[] = [];
	for (const block of blocks) {
		const moved = block.boxes.map((box) => shifted(box, childX, 0));
		const dy =
			offsets.length > 0
				? clearanceBelow(placed, moved, margin, SIDE_SLACK)
				: fold
					? Math.max(
							clearanceBelow(placed, moved, FOLD_GAP, SIDE_SLACK),
							node.y1 + FOLD_GAP - block.top,
						)
					: 0;
		offsets.push(dy);
		placed.push(...moved.map((box) => shifted(box, 0, dy)));
	}
	const first = offsets[0]!;
	const last = offsets.at(-1)!;
	const folded = new Set(blocks.flatMap((block) => [...block.folded]));
	if (fold) folded.add(topic.id);
	const run = fold ? 0 : topic.width + CHILD_GAP + Math.min(FAN_RUN, FAN_SLOPE * (last - first));
	const middle = fold ? 0 : (first + last) / 2;
	const places = new Map<string, Place>([[topic.id, { x: 0, y: 0 }]]);
	blocks.forEach((block, index) => {
		for (const [id, place] of block.places)
			places.set(id, { x: place.x + childX + run, y: place.y + offsets[index]! - middle });
	});
	const fan: Box = fold
		? { x0: FOLD_PORT, x1: childX, y0: node.y1, y1: last }
		: { x0: topic.width, x1: run, y0: first - middle, y1: last - middle };
	const children = (fold ? placed.slice(1) : placed).map((box) => shifted(box, run, -middle));
	return finish([node, fan, ...children], places, folded);
}

function bandGap(above: Block, below: Block): number {
	return above.places.size === 1 && below.places.size === 1 ? SUBTREE_MARGIN : BRANCH_MARGIN;
}

function stackHeight(blocks: readonly Block[], spread = 0): number {
	return blocks.reduce(
		(sum, block, index) =>
			sum +
			(block.bottom - block.top) +
			(index === 0 ? 0 : bandGap(blocks[index - 1]!, block) + spread),
		0,
	);
}

function splitSides(blocks: readonly Block[]): number {
	let best = blocks.length;
	let bestDifference = Infinity;
	const preferred = Math.ceil(blocks.length / 2);
	for (let split = 1; split <= blocks.length; split += 1) {
		const difference = Math.abs(
			stackHeight(blocks.slice(0, split)) - stackHeight(blocks.slice(split)),
		);
		if (
			difference < bestDifference - 1e-6 ||
			(Math.abs(difference - bestDifference) <= 1e-6 &&
				Math.abs(split - preferred) < Math.abs(best - preferred))
		) {
			best = split;
			bestDifference = difference;
		}
	}
	return best;
}

function stackSide(blocks: readonly Block[], spread: number, middle: number): number[] {
	const centers: number[] = [];
	let top = middle - stackHeight(blocks, spread) / 2;
	blocks.forEach((block, index) => {
		if (index > 0) top += bandGap(blocks[index - 1]!, block) + spread;
		centers.push(top - block.top);
		top += block.bottom - block.top;
	});
	return centers;
}

function staggerFor(
	right: number | undefined,
	left: number | undefined,
	wanted: number,
	center: number,
): number {
	const height = (offset: number) => {
		const spans = [
			[-center / 2, center / 2],
			...(right === undefined ? [] : [[-offset - right / 2, -offset + right / 2]]),
			...(left === undefined ? [] : [[offset - left / 2, offset + left / 2]]),
		] as const;
		return Math.max(...spans.map(([, bottom]) => bottom)) - Math.min(...spans.map(([top]) => top));
	};
	let low = 0;
	let high = (Math.max(right ?? 0, left ?? 0) + center) / 2 + BRANCH_MARGIN;
	if (height(high) <= wanted) return high;
	if (height(low) >= wanted) return 0;
	for (let step = 0; step < 24; step += 1) {
		const middle = (low + high) / 2;
		if (height(middle) < wanted) low = middle;
		else high = middle;
	}
	return high;
}

function arrangeBands(root: Topic, foldDepth: number, mirrored: boolean): Band[] {
	const blocks = root.children.map((topic) => layoutBlock(topic, foldDepth));
	const split = splitSides(blocks);
	const indexes = blocks.map((_, index) => index);
	const rightIndexes = indexes.slice(0, split);
	const leftIndexes = indexes.slice(split).toReversed();
	const right = rightIndexes.map((index) => blocks[index]!);
	const left = leftIndexes.map((index) => blocks[index]!);
	const halfWidth = root.width / 2;
	const halfHeight = root.height / 2;
	const base = halfWidth + ROOT_GAP;
	const extent = (side: readonly Block[]) =>
		Math.max(halfWidth, ...side.map((block) => base + block.outer));
	const width = extent(right) + extent(left);
	const natural = Math.max(root.height, stackHeight(right), stackHeight(left));
	const wanted = (width + 2 * EXPORT_PADDING) / TARGET_ASPECT - 2 * EXPORT_PADDING;
	const short = Math.max(0, wanted - natural);
	const readable = (width + 2 * EXPORT_PADDING) / MAX_ASPECT - 2 * EXPORT_PADDING;
	const span = (side: readonly Block[]) => (side[0] ? side[0].bottom - side[0].top : undefined);
	const stagger =
		right.length <= 1 && left.length <= 1
			? staggerFor(span(right), span(left), readable, root.height)
			: 0;
	const placeSide = (side: readonly Block[], sign: 1 | -1, middle: number): Band[] => {
		const gap = (height: number) => Math.max(0, height - stackHeight(side)) / (side.length - 1);
		const spread = side.length > 1 ? Math.max(Math.min(MAX_SPREAD, gap(wanted)), gap(readable)) : 0;
		const centers = stackSide(side, short > 0 ? spread : 0, middle);
		return side.map((block, index) => ({
			block,
			side: (mirrored ? -sign : sign) as 1 | -1,
			y: centers[index]!,
			inner: base,
		}));
	};
	const bands: Band[] = [];
	placeSide(right, 1, -stagger).forEach((band, index) => (bands[rightIndexes[index]!] = band));
	placeSide(left, -1, stagger).forEach((band, index) => (bands[leftIndexes[index]!] = band));
	const farthest = Math.max(...bands.map((band) => Math.abs(band.y)));
	return bands.map((band) => {
		if (farthest === 0) return band;
		const arc = ARC_PULL * (band.y / farthest) ** 2;
		const beside =
			band.y + band.block.bottom > -halfHeight - BRANCH_MARGIN &&
			band.y + band.block.top < halfHeight + BRANCH_MARGIN;
		return {
			...band,
			inner: beside
				? Math.max(base - arc * ROOT_GAP, halfWidth + CHILD_GAP)
				: Math.max(base - arc * base, CHILD_GAP),
		};
	});
}

function placeTopics(root: Topic, bands: readonly Band[]): PlacedTopic[] {
	const center: PlacedTopic = {
		topic: root,
		parent: undefined,
		branch: -1,
		side: 1,
		folded: false,
		x: -root.width / 2,
		y: -root.height / 2,
	};
	const placed: PlacedTopic[] = [center];
	const visit = (topic: Topic, parent: PlacedTopic, band: Band, branch: number) => {
		const place = band.block.places.get(topic.id)!;
		const inner = band.inner + place.x;
		const entry: PlacedTopic = {
			topic,
			parent,
			branch,
			side: band.side,
			folded: parent.branch !== -1 && band.block.folded.has(parent.topic.id),
			x: band.side === 1 ? inner : -inner - topic.width,
			y: band.y + place.y - topic.height / 2,
		};
		placed.push(entry);
		for (const child of topic.children) visit(child, entry, band, branch);
	};
	root.children.forEach((topic, branch) => visit(topic, center, bands[branch]!, branch));
	return placed;
}

function exportAspect(placed: readonly PlacedTopic[]): number {
	const xs = placed.flatMap((entry) => [entry.x, entry.x + entry.topic.width]);
	const ys = placed.flatMap((entry) => [entry.y, entry.y + entry.topic.height]);
	return (
		(Math.max(...xs) - Math.min(...xs) + 2 * EXPORT_PADDING) /
		(Math.max(...ys) - Math.min(...ys) + 2 * EXPORT_PADDING)
	);
}

function depthOf(topic: Topic): number {
	return Math.max(topic.depth, ...topic.children.map(depthOf));
}

function placeWithLeastFolding(root: Topic, mirrored: boolean): PlacedTopic[] {
	const place = (foldDepth: number) => placeTopics(root, arrangeBands(root, foldDepth, mirrored));
	let best = place(Infinity);
	for (let foldDepth = depthOf(root) - 1; foldDepth >= 1; foldDepth -= 1) {
		if (exportAspect(best) <= MAX_ASPECT + 0.01) break;
		const folded = place(foldDepth);
		if (exportAspect(folded) < exportAspect(best)) best = folded;
	}
	return best;
}

function round(value: number): number {
	return Math.round(value * 100) / 100;
}

interface TopicBox {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

type ConnectorPoints = [ScenePoint, ...ScenePoint[]];

interface MindmapLabelLayout {
	readonly text: string;
	readonly x: number;
	readonly y: number;
	readonly fontSize: number;
	readonly maxWidth: number;
}

interface MindmapConnectorLayout {
	readonly parentId: string;
	readonly points: ConnectorPoints;
}

interface MindmapBranch {
	readonly index: number;
	readonly id: string;
}

export interface MindmapTopicLayout extends TopicBox {
	readonly id: string;
	readonly depth: number;
	readonly shape: "ellipse" | "rectangle";
	readonly branch: MindmapBranch | undefined;
	readonly label: MindmapLabelLayout;
	readonly connector: MindmapConnectorLayout | undefined;
}

interface MindmapLayout {
	readonly topics: readonly MindmapTopicLayout[];
	readonly width: number;
	readonly height: number;
}

function curvePoints(
	controls: readonly [ScenePoint, ScenePoint, ScenePoint, ScenePoint],
): ConnectorPoints {
	const [start, , , end] = controls;
	if (Math.abs(end.y - start.y) < 0.5)
		return [
			{ x: round(start.x), y: round(start.y) },
			{ x: round(end.x), y: round(end.y) },
		];
	return cubicConnectorPoints(controls);
}

function innerEdge(box: TopicBox, side: 1 | -1): ScenePoint {
	return { x: side === 1 ? box.x : box.x + box.width, y: box.y + box.height / 2 };
}

function rootPorts(
	center: TopicBox,
	branches: readonly { readonly id: string; readonly box: TopicBox; readonly side: 1 | -1 }[],
): Map<string, number> {
	const a = center.width / 2;
	const b = center.height / 2;
	const ports = new Map<string, number>();
	for (const side of [1, -1] as const) {
		const rays = branches
			.filter((branch) => branch.side === side)
			.map((branch) => {
				const end = innerEdge(branch.box, side);
				const angle = Math.atan2((end.y - center.y - b) / b, (side * (end.x - center.x - a)) / a);
				return { id: branch.id, angle };
			})
			.toSorted((left, right) => left.angle - right.angle);
		const first = rays[0]?.angle ?? 0;
		const last = rays.at(-1)?.angle ?? 0;
		rays.forEach((ray, index) => {
			const even =
				rays.length === 1 ? ray.angle : first + ((last - first) * index) / (rays.length - 1);
			ports.set(ray.id, (ray.angle + even) / 2);
		});
	}
	return ports;
}

function connector(
	child: TopicBox,
	parent: TopicBox,
	entry: PlacedTopic,
	port: number | undefined,
): ConnectorPoints {
	const side = entry.side;
	const end = innerEdge(child, side);
	if (port !== undefined) {
		const a = parent.width / 2;
		const b = parent.height / 2;
		const start = {
			x: parent.x + a + side * a * Math.cos(port),
			y: parent.y + b + b * Math.sin(port),
		};
		return curvePoints([
			start,
			{
				x: start.x + ROOT_REACH * (end.x - start.x),
				y: start.y + ROOT_REACH * (end.y - start.y),
			},
			{ x: end.x - side * CURVE_REACH * Math.abs(end.x - start.x), y: end.y },
			end,
		]);
	}
	if (entry.folded) {
		const start = {
			x: side === 1 ? parent.x + FOLD_PORT : parent.x + parent.width - FOLD_PORT,
			y: parent.y + parent.height,
		};
		return curvePoints([
			start,
			{ x: start.x, y: start.y + CURVE_REACH * (end.y - start.y) },
			{ x: end.x - side * CURVE_REACH * Math.abs(end.x - start.x), y: end.y },
			end,
		]);
	}
	const start = {
		x: side === 1 ? parent.x + parent.width : parent.x,
		y: parent.y + parent.height / 2,
	};
	const reach = CURVE_REACH * Math.abs(end.x - start.x);
	return curvePoints([
		start,
		{ x: start.x + side * reach, y: start.y },
		{ x: end.x - side * reach, y: end.y },
		end,
	]);
}

function framedBoxes(placed: readonly PlacedTopic[]): Map<string, TopicBox> {
	const dx = Math.round(PADDING - Math.min(...placed.map((entry) => entry.x)));
	const dy = Math.round(PADDING - Math.min(...placed.map((entry) => entry.y)));
	return new Map(
		placed.map((entry) => [
			entry.topic.id,
			{
				x: Math.round(entry.x) + dx,
				y: Math.round(entry.y) + dy,
				width: entry.topic.width,
				height: entry.topic.height,
			},
		]),
	);
}

export function layoutMindmapDiagram(diagram: Mindmap): MindmapLayout {
	const root = measureTopics(diagram);
	const placed = placeWithLeastFolding(root, diagram.layout.direction === "RL");
	const boxes = framedBoxes(placed);
	const ports = rootPorts(
		boxes.get(root.id)!,
		placed.flatMap((entry) =>
			entry.topic.depth === 1
				? [{ id: entry.topic.id, box: boxes.get(entry.topic.id)!, side: entry.side }]
				: [],
		),
	);
	const topics = placed.map((entry): MindmapTopicLayout => {
		const { topic, parent } = entry;
		const box = boxes.get(topic.id)!;
		return {
			...box,
			id: topic.id,
			depth: topic.depth,
			shape: topic.depth === 0 ? "ellipse" : "rectangle",
			branch:
				entry.branch === -1
					? undefined
					: { index: entry.branch, id: root.children[entry.branch]!.id },
			label: {
				text: topic.text,
				x: box.x + topic.width / 2,
				y: box.y + topic.height / 2,
				fontSize: topic.fontSize,
				maxWidth: Math.max(1, topic.width - 24),
			},
			connector: parent
				? {
						parentId: parent.topic.id,
						points: connector(box, boxes.get(parent.topic.id)!, entry, ports.get(topic.id)),
					}
				: undefined,
		};
	});
	const right = Math.max(...topics.map((topic) => topic.x + topic.width));
	const bottom = Math.max(...topics.map((topic) => topic.y + topic.height));
	return { topics, width: right + PADDING, height: bottom + PADDING };
}
