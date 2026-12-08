import { routingCorridorGap, routingQualityScale } from "@sketchi/drawing";

import { type GraphAnchor } from "../../../graph/graph-options";
import { type ClassLayoutBox, type ClassLayoutLink, graphOf } from "./class-graph";
import { type ClassPlacementOptions } from "./placement-options";
import {
	BOX_GAP,
	CLASS_END_RUN,
	CLASS_TRACK_STEP,
	CLEAR_LABEL_ROOM,
	CORRIDOR_WIDTH,
	PORT_MARGIN,
	type Spacing,
} from "./placement-spacing";
import { assignRows } from "./rows";
import { type Layers, alignColumns, layersOf, orderRows } from "./row-order";
import { type End, type Side, endsOf, horizontal, placePorts } from "./ports";
import { type Jog, assignTracks, straightenCorridors } from "./tracks";

const PORT_STEP = 32;
/** Height a channel adds above its tracks when a named line crosses it: a name on three lines. */
const NAME_ROOM = 54;
/** Lines of two neighboring rows keep this far apart across their channel, so none reads as the other. */
const LANE_CLEARANCE = 20;
/** Room past the reader's corridor gap, for the export's padding and labels the estimate leaves out. */
const LANE_MARGIN = 4;
/** Times a layout grows crowded boxes and runs again. */
const MAX_GROWTH = 2;
/** Run out of a box's side before a loop back to the same box turns. */
const LOOP_RUN = 40;

export interface ClassPlacement {
	readonly boxes: ReadonlyMap<
		string,
		{ readonly x: number; readonly y: number; readonly width: number; readonly height: number }
	>;
	/** Every relationship end, by `<id>:source` (its `from`) or `<id>:target` (its `to`). */
	readonly anchors: ReadonlyMap<string, GraphAnchor>;
	/** The row each box stands in, from the top. */
	readonly rows: ReadonlyMap<string, number>;
}

interface Arrangement {
	readonly boxes: readonly ClassLayoutBox[];
	readonly links: readonly ClassLayoutLink[];
	readonly layers: Layers;
	readonly rows: readonly (readonly number[])[];
	readonly center: number[];
	readonly ends: readonly End[];
	readonly linkEnds: readonly (readonly [End, End])[];
	readonly spacing: Spacing;
}

/**
 * Place every class: rows, order within them, columns aligned, ports, and
 * channels for the lines. A box with more ends on a side than that side holds
 * a port step apart grows to hold them, and the layout runs again with it.
 */
export function placeClasses(
	boxes: readonly ClassLayoutBox[],
	links: readonly ClassLayoutLink[],
	options: ClassPlacementOptions,
): ClassPlacement {
	return placeAttempt(boxes, links, options, 0);
}

function placeAttempt(
	boxes: readonly ClassLayoutBox[],
	links: readonly ClassLayoutLink[],
	options: ClassPlacementOptions,
	attempt: number,
): ClassPlacement {
	const graph = graphOf(boxes, links);
	const row = assignRows(graph, options);
	const layers = layersOf(graph, row);
	const room = sameRowRoom(links, layers);
	const rows = orderRows(layers, room);
	widenPastCorridors(room, links, layers, rows, options);
	widenAroundLoops(room, links, layers, rows);
	const center = alignColumns(layers, room, rows);
	const spacing = lineSpacing(boxes, rows, center, options);
	const ends = endsOf(graph, layers, rows, center);
	if (attempt < MAX_GROWTH) {
		const grown = grownForPorts(boxes, ends, spacing);
		if (grown) return placeAttempt(grown, links, options, attempt + 1);
	}
	const ports = () =>
		placePorts(
			ends,
			center,
			(item) => boxSize(boxes, item),
			(end) => {
				const link = links[end.link]!;
				return { end: end.end === "source" ? link.fromLabel : link.toLabel, name: link.label };
			},
			(item) => layers.row[item]!,
			spacing,
		);
	const needs = ports();
	if (options.labelRoom && attempt < MAX_GROWTH) {
		const grown = grownForLabels(boxes, needs);
		if (grown) return placeAttempt(grown, links, options, attempt + 1);
	}
	const linkEnds = links.map((_, index) =>
		(["source", "target"] as const).map((key) =>
			ends.find((end) => end.link === index && end.end === key)!,
		),
	) as [End, End][];
	const arrangement: Arrangement = {
		boxes,
		links,
		layers,
		rows,
		center,
		ends,
		linkEnds,
		spacing,
	};
	straightenCorridors(
		layers,
		room,
		rows,
		center,
		(link) => corridorTargets(arrangement, link),
		ends.flatMap((end) =>
			horizontal(end.side) && !end.loop
				? [{ link: end.link, row: layers.row[end.box]!, x: portX(arrangement, end) }]
				: [],
		),
		spacing,
	);
	// Ports then follow the corridors where they settled, so lines keep their order across rows.
	if (layers.corridor.some(Boolean)) ports();
	return finishedPlacement(arrangement);
}

function widenRoom(room: Map<string, number>, a: number, b: number, need: number): void {
	const key = a < b ? `${a}:${b}` : `${b}:${a}`;
	room.set(key, Math.max(room.get(key) ?? 0, need));
}

// Room a line between two neighbors needs for its labels and heads.
function sameRowRoom(links: readonly ClassLayoutLink[], layers: Layers): Map<string, number> {
	const room = new Map<string, number>();
	for (const [index, link] of links.entries()) {
		const chain = layers.chains[index]!;
		const [from, to] = [chain[0]!, chain.at(-1)!];
		if (from === to || layers.row[from] !== layers.row[to]) continue;
		widenRoom(
			room,
			from,
			to,
			Math.max(CLASS_END_RUN, link.fromLabel + 16) +
				(link.label > 0 ? link.label + 16 : 0) +
				Math.max(CLASS_END_RUN, link.toLabel + 16),
		);
	}
	return room;
}

// A corridor between two neighbors a line joins stands clear of the labels at both its ends.
function widenPastCorridors(
	room: Map<string, number>,
	links: readonly ClassLayoutLink[],
	layers: Layers,
	rows: readonly (readonly number[])[],
	options: ClassPlacementOptions,
): void {
	for (const [index, link] of links.entries()) {
		const chain = layers.chains[index]!;
		const [from, to] = [chain[0]!, chain.at(-1)!];
		if (from === to || layers.row[from] !== layers.row[to]) continue;
		const items = rows[layers.row[from]!]!;
		const [p, q] = [items.indexOf(from), items.indexOf(to)];
		const between = items.slice(Math.min(p, q) + 1, Math.max(p, q));
		if (between.length === 0 || between.some((item) => !layers.corridor[item])) continue;
		const [near, far] = p < q ? [from, to] : [to, from];
		const [nearLabel, farLabel] =
			p < q ? [link.fromLabel, link.toLabel] : [link.toLabel, link.fromLabel];
		const past = options.labelRoom ? CLEAR_LABEL_ROOM : 16;
		widenRoom(room, near, between[0]!, Math.max(CLASS_END_RUN, nearLabel + past));
		widenRoom(room, between.at(-1)!, far, Math.max(CLASS_END_RUN, farLabel + past));
	}
}

function loopRun(link: ClassLayoutLink): number {
	return Math.max(LOOP_RUN, Math.max(link.fromLabel, link.toLabel) + 24);
}

// A loop keeps room for its run and labels from the nearest box on each side,
// past any corridor between them.
function widenAroundLoops(
	room: Map<string, number>,
	links: readonly ClassLayoutLink[],
	layers: Layers,
	rows: readonly (readonly number[])[],
): void {
	for (const [index, link] of links.entries()) {
		if (link.from !== link.to) continue;
		const item = layers.chains[index]![0]!;
		const items = rows[layers.row[item]!]!;
		const boxes = items.filter((other) => !layers.corridor[other]);
		const place = boxes.indexOf(item);
		const at = items.indexOf(item);
		const need = loopRun(link) + link.label + 2 * CLASS_TRACK_STEP + BOX_GAP;
		for (const other of [boxes[place - 1], boxes[place + 1], items[at - 1], items[at + 1]])
			if (other !== undefined) widenRoom(room, item, other, need);
	}
}

function boxSize(boxes: readonly ClassLayoutBox[], item: number): ClassLayoutBox {
	return item < boxes.length ? boxes[item]! : { id: "", width: CORRIDOR_WIDTH, height: 0 };
}

// Lines stand at least a reader's corridor gap apart at the size the layout will export at.
function lineSpacing(
	boxes: readonly ClassLayoutBox[],
	rows: readonly (readonly number[])[],
	center: readonly number[],
	options: ClassPlacementOptions,
): Spacing {
	const extent = {
		width:
			Math.max(...boxes.map((box, item) => center[item]! + box.width / 2)) -
			Math.min(...boxes.map((box, item) => center[item]! - box.width / 2)),
		height: rows.reduce(
			(sum, items) =>
				sum +
				Math.max(
					0,
					...items.filter((item) => item < boxes.length).map((item) => boxes[item]!.height),
				) +
				2 * CLASS_END_RUN +
				CLASS_TRACK_STEP,
			0,
		),
	};
	const gap = Math.ceil(routingCorridorGap(routingQualityScale(extent))) + LANE_MARGIN;
	return {
		port: Math.max(PORT_STEP, gap),
		track: Math.max(CLASS_TRACK_STEP, gap),
		lane: Math.max(LANE_CLEARANCE, gap),
		clearLabels: options.labelRoom === true,
	};
}

function grownForPorts(
	boxes: readonly ClassLayoutBox[],
	ends: readonly End[],
	spacing: Spacing,
): ClassLayoutBox[] | undefined {
	const grown = boxes.map((box, item) => {
		const count = (side: Side) =>
			ends.filter((end) => end.box === item && end.side === side).length;
		const need = (side: Side) => 2 * PORT_MARGIN + Math.max(0, count(side) - 1) * spacing.port;
		const width = Math.ceil(Math.max(box.width, need("top"), need("bottom")));
		const height = Math.ceil(Math.max(box.height, need("left"), need("right")));
		return width === box.width && height === box.height ? box : { ...box, width, height };
	});
	return grown.some((box, item) => box !== boxes[item]) ? grown : undefined;
}

// With room kept for clear labels, a box too short for it grows and the layout runs again.
function grownForLabels(
	boxes: readonly ClassLayoutBox[],
	needs: ReadonlyMap<number, { readonly width: number; readonly height: number }>,
): ClassLayoutBox[] | undefined {
	const grown = boxes.map((box, item) => {
		const need = needs.get(item);
		const [width, height] = [
			Math.ceil(Math.max(box.width, need?.width ?? 0)),
			Math.ceil(Math.max(box.height, need?.height ?? 0)),
		];
		return width === box.width && height === box.height ? box : { ...box, width, height };
	});
	return grown.some((box, item) => box !== boxes[item]) ? grown : undefined;
}

function boxLeft({ boxes, center }: Arrangement, item: number): number {
	return center[item]! - boxSize(boxes, item).width / 2;
}

function portX(arrangement: Arrangement, end: End): number {
	return boxLeft(arrangement, end.box) + end.at;
}

function corridorTargets(arrangement: Arrangement, link: number): readonly number[] {
	const { layers, linkEnds } = arrangement;
	const [source, target] = linkEnds[link]!;
	const upperFirst = layers.row[source.box]! < layers.row[target.box]!;
	return upperFirst
		? [portX(arrangement, source), portX(arrangement, target)]
		: [portX(arrangement, target), portX(arrangement, source)];
}

// Rows top-aligned; each channel holds its jogs' tracks between two end runs. Channel
// `at` lies below row `at`; channel -1, above the first row, holds lines looping over it.
function finishedPlacement(arrangement: Arrangement): ClassPlacement {
	const { boxes, layers } = arrangement;
	const channels = jogChannels(arrangement);
	const { rowTop, trackY } = channelGeometry(arrangement, channels);
	const minX = Math.min(...boxes.map((_, item) => boxLeft(arrangement, item)));
	const placed = new Map(
		boxes.map((box, item) => [
			box.id,
			{
				x: Math.round(boxLeft(arrangement, item) - minX),
				y: rowTop[layers.row[item]!]!,
				width: box.width,
				height: box.height,
			},
		]),
	);
	return {
		boxes: placed,
		anchors: classAnchors(arrangement, endRuns(arrangement, channels, placed, trackY)),
		rows: new Map(boxes.map((box, item) => [box.id, layers.row[item]!])),
	};
}

function jogChannels(arrangement: Arrangement): Map<number, Jog[]> {
	const { links, layers, linkEnds, center } = arrangement;
	const channels = new Map<number, Jog[]>();
	const addJog = (at: number, jog: Jog) => channels.set(at, [...(channels.get(at) ?? []), jog]);
	for (const [index] of links.entries()) {
		const [source, target] = linkEnds[index]!;
		const chain = layers.chains[index]!;
		if (source.loop || source.side === "left" || source.side === "right") continue;
		if (source.side === target.side) {
			const [a, b] = [portX(arrangement, source), portX(arrangement, target)];
			const at = layers.row[chain[0]!]!;
			const over = source.side === "top";
			addJog(over ? at - 1 : at, {
				ends: [source, target],
				upper: over ? [] : [a, b],
				lower: over ? [a, b] : [],
				min: Math.min(a, b),
				max: Math.max(a, b),
				track: 0,
			});
			continue;
		}
		// Down the chain from its upper end: each stretch between neighboring rows.
		const items = layers.row[chain[0]!]! < layers.row[chain.at(-1)!]! ? chain : chain.toReversed();
		const [upperEnd, lowerEnd] = items[0] === chain[0] ? [source, target] : [target, source];
		for (const [at, item] of items.slice(1).entries()) {
			const previous = items[at]!;
			const top = previous === items[0] ? portX(arrangement, upperEnd) : center[previous]!;
			const bottom = item === items.at(-1) ? portX(arrangement, lowerEnd) : center[item]!;
			if (Math.abs(top - bottom) < 0.5) continue;
			addJog(layers.row[previous]!, {
				ends: [
					...(previous === items[0] ? [upperEnd] : []),
					...(item === items.at(-1) ? [lowerEnd] : []),
				],
				upper: [top],
				lower: [bottom],
				min: Math.min(top, bottom),
				max: Math.max(top, bottom),
				track: 0,
			});
		}
	}
	return channels;
}

function channelGeometry(
	{ boxes, links, layers, rows, linkEnds, spacing }: Arrangement,
	channels: ReadonlyMap<number, Jog[]>,
): {
	readonly rowTop: readonly number[];
	readonly trackY: (at: number, track: number) => number;
} {
	const rowCount = rows.length;
	const rowHeight = rows.map((items) =>
		Math.max(0, ...items.filter((item) => item < boxes.length).map((item) => boxes[item]!.height)),
	);
	const tracks = new Map(
		[...channels].map(([at, jogs]) => [at, assignTracks(jogs, spacing.track)]),
	);
	// Channels a named line crosses, between rows or under or over one, hold room for its name.
	const named = new Set<number>();
	for (const [index, link] of links.entries()) {
		const [source, target] = linkEnds[index]!;
		if (link.label === 0 || source.loop || source.side === "left" || source.side === "right")
			continue;
		const [a, b] = [layers.row[source.box]!, layers.row[target.box]!];
		if (source.side === target.side) named.add(source.side === "top" ? a - 1 : a);
		else for (let at = Math.min(a, b); at < Math.max(a, b); at += 1) named.add(at);
	}
	const extra = (at: number) => (named.has(at) ? NAME_ROOM : 0);
	const channelHeight = (at: number) =>
		2 * CLASS_END_RUN + extra(at) + Math.max(0, (tracks.get(at) ?? 0) - 1) * spacing.track;
	const rowTop: number[] = [];
	let y = tracks.has(-1) ? channelHeight(-1) : 0;
	for (let at = 0; at < rowCount; at += 1) {
		rowTop.push(y);
		y += rowHeight[at]! + channelHeight(at);
	}
	const rowBottom = (at: number) => (at < 0 ? 0 : rowTop[at]! + rowHeight[at]!);
	return {
		rowTop,
		trackY: (at, track) => rowBottom(at) + CLASS_END_RUN + extra(at) + track * spacing.track,
	};
}

function endRuns(
	{ boxes, links, ends, spacing }: Arrangement,
	channels: ReadonlyMap<number, readonly Jog[]>,
	placed: ReadonlyMap<string, { readonly y: number; readonly height: number }>,
	trackY: (at: number, track: number) => number,
): Map<End, number> {
	const runs = new Map<End, number>();
	for (const [at, jogs] of channels)
		for (const jog of jogs)
			for (const end of jog.ends) {
				const position = placed.get(boxes[end.box]!.id)!;
				const edge = end.side === "bottom" ? position.y + position.height : position.y;
				runs.set(end, Math.abs(trackY(at, jog.track) - edge));
			}
	// Loops on one side nest, the later outside the earlier.
	for (const end of ends) {
		if (!end.loop) continue;
		const outer = ends
			.filter(
				(other) =>
					other.loop && other.box === end.box && other.side === end.side && other.slot < end.slot,
			)
			.reduce((widest, other) => Math.max(widest, loopRun(links[other.link]!)), 0);
		runs.set(end, Math.max(loopRun(links[end.link]!), outer + spacing.track));
	}
	return runs;
}

function classAnchors(
	{ boxes, links, ends }: Arrangement,
	runs: ReadonlyMap<End, number>,
): Map<string, GraphAnchor> {
	return new Map<string, GraphAnchor>(
		ends.map((end) => {
			const box = boxes[end.box]!;
			const along = horizontal(end.side) ? box.width : box.height;
			const run = runs.get(end);
			return [
				`${links[end.link]!.id}:${end.end}`,
				{ side: end.side, offset: end.at - along / 2, ...(run === undefined ? {} : { run }) },
			] as const;
		}),
	);
}
