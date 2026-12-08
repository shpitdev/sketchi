import { isotonic } from "../../rank-sequences";

import { type GraphAnchor } from "../../../graph/graph-options";
import { type ClassLayoutBox, type Graph } from "./class-graph";
import { type Layers } from "./row-order";
import { CLEAR_LABEL_ROOM, PORT_MARGIN, type Spacing } from "./placement-spacing";

/**
 * Room a port keeps beside it for its labels: past a label's width beside a
 * vertical run (its offset from the line and its clearance), or a label's
 * height above or below a horizontal one.
 */
const LABEL_ROOM = 14;
const LABEL_ROW = 26;
const CLEAR_LABEL_ROW = 40;
/** No port sits nearer a compartment's divider than this, so no line reads as its continuation. */
const DIVIDER_CLEARANCE = 8;
/** A line between rows whose ends lie this close moves one end onto the other's line. */
const SNAP = 36;
/** Distance between a loop's two ends: room inside it for a label at each. */
const LOOP_SPAN = 64;

export type Side = GraphAnchor["side"];

/** One relationship end on its box: its side and its place along that side. */
export interface End {
	readonly link: number;
	readonly end: "source" | "target";
	readonly box: number;
	side: Side;
	/** Along the side: x for the top and bottom, y for the left and right, from the box's corner. */
	at: number;
	/** The item this end's line heads to first: the partner box, or the corridor it passes. */
	readonly toward: number;
	loop: boolean;
	/** A loop's place among the loops on its side: each later one nests outside the earlier. */
	slot: number;
}

/**
 * Which side each end leaves its box by: down to a lower row and up to a
 * higher one, facing each other side by side in a row, around through the
 * channel above or below (whichever its line crosses fewer lines in) when
 * another box stands between them, and out and back on one side for a
 * relationship to its own class.
 */
export function endsOf(
	graph: Graph,
	layers: Layers,
	rows: readonly (readonly number[])[],
	center: readonly number[],
): End[] {
	const position = new Map<number, number>();
	for (const items of rows) for (const [index, item] of items.entries()) position.set(item, index);
	const ends: End[] = [];
	const sideUse = new Map<string, number>();
	const countSide = (item: number, side: Side) =>
		sideUse.set(`${item}:${side}`, (sideUse.get(`${item}:${side}`) ?? 0) + 1);
	const loops: End[][] = [];
	const make = (link: number, end: "source" | "target", item: number, toward: number, side: Side) =>
		({ link, end, box: item, side, at: 0, toward, loop: false, slot: 0 }) satisfies End;
	// Lines reaching a row's boxes from the channel above or below it, at their centers.
	const crossed = (at: number, low: number, high: number, above: boolean) =>
		layers.segments.filter(({ upper, lower }) => {
			const item = above ? lower : upper;
			return layers.row[item] === at && center[item]! > low && center[item]! < high;
		}).length;
	for (const [index] of graph.links.entries()) {
		const chain = layers.chains[index]!;
		const [from, to] = [chain[0]!, chain.at(-1)!];
		if (from === to) {
			loops.push([
				make(index, "source", from, from, "right"),
				make(index, "target", to, to, "right"),
			]);
			continue;
		}
		if (layers.row[from] === layers.row[to]) {
			const [p, q] = [position.get(from)!, position.get(to)!];
			const at = layers.row[from]!;
			const items = rows[at]!;
			const between = items
				.slice(Math.min(p, q) + 1, Math.max(p, q))
				.some((item) => !layers.corridor[item]);
			let sides: [Side, Side] = p < q ? ["right", "left"] : ["left", "right"];
			if (between) {
				const [low, high] = [center[from]!, center[to]!].sort((a, b) => a - b) as [number, number];
				const [above, below] = [crossed(at, low, high, true), crossed(at, low, high, false)];
				const top = above < below || (above === below && at === 0);
				sides = top ? ["top", "top"] : ["bottom", "bottom"];
			}
			ends.push(
				make(index, "source", from, to, sides[0]),
				make(index, "target", to, from, sides[1]),
			);
			countSide(from, sides[0]);
			countSide(to, sides[1]);
			continue;
		}
		const down = layers.row[from]! < layers.row[to]!;
		ends.push(
			make(index, "source", from, chain[1]!, down ? "bottom" : "top"),
			make(index, "target", to, chain.at(-2)!, down ? "top" : "bottom"),
		);
	}
	// A loop goes out and back on a side of its box no other line uses: its right or
	// left, or over the top of the first row or under the last, where nothing runs.
	// Without one, it takes the right or left side fewer neighbors' lines use, so it
	// crosses none of them, and loops on one side nest.
	const nested = new Map<string, number>();
	const lastRow = rows.length - 1;
	for (const pair of loops) {
		const item = pair[0]!.box;
		const used = (side: Side) => ends.some((end) => end.box === item && end.side === side);
		const open = (["right", "left", "top", "bottom"] as const).filter(
			(side) =>
				!used(side) &&
				(side === "right" ||
					side === "left" ||
					(side === "top" ? layers.row[item] === 0 : layers.row[item] === lastRow)),
		);
		const side: Side =
			open[0] ??
			((sideUse.get(`${item}:right`) ?? 0) <= (sideUse.get(`${item}:left`) ?? 0)
				? "right"
				: "left");
		const slot = nested.get(`${item}:${side}`) ?? 0;
		nested.set(`${item}:${side}`, slot + 1);
		for (const end of pair) {
			end.side = side;
			end.loop = true;
			end.slot = slot;
		}
		ends.push(...pair);
	}
	return ends;
}

function partnerOf(ends: readonly End[], end: End): End {
	return ends.find((other) => other.link === end.link && other !== end)!;
}

export const horizontal = (side: Side) => side === "top" || side === "bottom";

interface PortSheet {
	readonly ends: readonly End[];
	readonly center: readonly number[];
	readonly box: (item: number) => ClassLayoutBox;
	readonly labels: (end: End) => { readonly end: number; readonly name: number };
	readonly rowOf: (item: number) => number;
	readonly spacing: Spacing;
	readonly sides: ReadonlyMap<string, End[]>;
}

/**
 * Spread the ends on each side of each box, each at a port of its own, in
 * the order of where their lines head, and as near as that allows to the
 * point their line heads for, so lines between rows run straight where they
 * can. A line that would still jog a little runs straight when one end can
 * move onto the other's line, and no port sits on a compartment's divider.
 * Returns the length each box needs across and down to hold every side's
 * ports with all their room.
 */
export function placePorts(
	ends: readonly End[],
	center: readonly number[],
	box: (item: number) => ClassLayoutBox,
	labels: (end: End) => { readonly end: number; readonly name: number },
	rowOf: (item: number) => number,
	spacing: Spacing,
): Map<number, { width: number; height: number }> {
	const sides = new Map<string, End[]>();
	for (const end of ends) {
		const key = `${end.box}:${end.side}`;
		sides.set(key, [...(sides.get(key) ?? []), end]);
	}
	const sheet: PortSheet = { ends, center, box, labels, rowOf, spacing, sides };
	spreadEnds(sheet);
	straightenNearJogs(sheet);
	clearFacingPorts(sheet);
	moveOffDividers(sheet);
	return sideNeeds(sheet);
}

function boxLeft({ center, box }: PortSheet, item: number): number {
	return center[item]! - box(item).width / 2;
}

function sideLength({ box }: PortSheet, end: End): number {
	return horizontal(end.side) ? box(end.box).width : box(end.box).height;
}

// Neighboring ports keep a step apart and room between them for the labels
// beside their lines: an end's multiplicity or role and, on a line between
// rows, its name wrapped onto two lines. A side too short shares out what it has.
function labelRoomOf({ labels, spacing }: PortSheet, end: End): number {
	const { end: label, name } = labels(end);
	if (!horizontal(end.side))
		return label > 0 ? (spacing.clearLabels ? CLEAR_LABEL_ROW : LABEL_ROW) : 0;
	// A name on two lines runs a word wider than half of it.
	const widest = Math.max(label, end.loop || name === 0 ? 0 : Math.ceil(name / 2) + LABEL_ROOM);
	return widest > 0 ? widest + (spacing.clearLabels ? CLEAR_LABEL_ROOM : LABEL_ROOM) : 0;
}

function portGap(sheet: PortSheet, a: End, b: End): number {
	const [p, q] = [labelRoomOf(sheet, a), labelRoomOf(sheet, b)];
	return Math.max(sheet.spacing.port, p > 0 && q > 0 ? p + q : Math.max(p, q));
}

// A short side gives up label room first and keeps a full step between ports;
// only when even the steps do not fit does it spread its ports evenly.
function portOffsets(sheet: PortSheet, ordered: readonly End[]): number[] {
	const portStep = sheet.spacing.port;
	const gaps = ordered.slice(1).map((end, index) => portGap(sheet, ordered[index]!, end));
	const room = sideLength(sheet, ordered[0]!) - 2 * PORT_MARGIN;
	const steps = gaps.length * portStep;
	const extra = gaps.reduce((sum, gap) => sum + gap - portStep, 0);
	const fitted =
		steps + extra <= room
			? gaps
			: steps <= room
				? gaps.map((gap) => portStep + ((gap - portStep) * (room - steps)) / extra)
				: gaps.map(() => room / gaps.length);
	const offsets = [0];
	for (const gap of fitted) offsets.push(offsets.at(-1)! + gap);
	return offsets;
}

// Heights on a side too near a divider of the end's box or, side by side, its partner's.
function nearDivider({ ends, box }: PortSheet, end: End, at: number): boolean {
	if (horizontal(end.side)) return false;
	const partner = partnerOf(ends, end);
	const dividers = [
		...(box(end.box).dividers ?? []),
		...(partner.loop ? [] : (box(partner.box).dividers ?? [])),
	];
	return dividers.some((divider) => Math.abs(divider - at) < DIVIDER_CLEARANCE);
}

// The middle of the height two boxes side by side share, off their dividers.
function clearMiddle(sheet: PortSheet, end: End): number {
	const { ends, box } = sheet;
	const partner = partnerOf(ends, end);
	const height = end.loop
		? box(end.box).height
		: Math.min(box(end.box).height, box(partner.box).height);
	const middle = Math.round(height / 2);
	for (let shift = 0; shift < height / 2 - PORT_MARGIN; shift += 2)
		for (const at of [middle + shift, middle - shift]) if (!nearDivider(sheet, end, at)) return at;
	return middle;
}

// Where along a side a port wants to be: level with its partner, or above the corridor it heads for.
function aimOf(sheet: PortSheet, end: End): number {
	const { ends, center, box, labels } = sheet;
	const portStep = sheet.spacing.port;
	const partner = partnerOf(ends, end);
	if (horizontal(end.side) && end.loop) {
		// Over or under its box, a loop's labels stand beside its two verticals, inside it.
		const span = Math.min(
			2 * Math.max(labels(end).end, labels(partner).end) +
				4 * PORT_MARGIN +
				2 * end.slot * portStep,
			box(end.box).width - 2 * PORT_MARGIN,
		);
		return box(end.box).width / 2 + ((end.end === "source" ? -1 : 1) * span) / 2;
	}
	if (horizontal(end.side)) {
		const x =
			partner.box === end.toward && !end.loop
				? boxLeft(sheet, partner.box) + partner.at
				: center[end.toward]!;
		return x - boxLeft(sheet, end.box);
	}
	if (end.loop) {
		const span = Math.min(
			LOOP_SPAN + 2 * end.slot * portStep,
			box(end.box).height - 2 * PORT_MARGIN,
		);
		return clearMiddle(sheet, end) + ((end.end === "source" ? -1 : 1) * span) / 2;
	}
	return partner.at;
}

function spreadEnds(sheet: PortSheet): void {
	const { ends, box, sides } = sheet;
	for (const end of ends)
		end.at = horizontal(end.side) ? box(end.box).width / 2 : clearMiddle(sheet, end);
	for (let pass = 0; pass < 8; pass += 1) {
		let moved = false;
		for (const list of sides.values()) {
			const length = sideLength(sheet, list[0]!);
			const desired = list.map((end) => aimOf(sheet, end));
			const order = list
				.map((_, index) => index)
				.sort(
					(a, b) =>
						desired[a]! - desired[b]! ||
						list[a]!.link - list[b]!.link ||
						(list[a]!.end === "source" ? -1 : 1),
				);
			// Fit each port near its aim, in order and its room apart, inside the side's margins.
			const offsets = portOffsets(
				sheet,
				order.map((index) => list[index]!),
			);
			const fitted = isotonic(
				order.map((index, slot) => desired[index]! - offsets[slot]!),
				order.map(() => 1),
			);
			const span = offsets.at(-1) ?? 0;
			order.forEach((index, slot) => {
				const start = Math.min(Math.max(fitted[slot]!, PORT_MARGIN), length - PORT_MARGIN - span);
				const at = Math.round(start + offsets[slot]!);
				if (at !== list[index]!.at) moved = true;
				list[index]!.at = at;
			});
		}
		if (!moved) break;
	}
}

// A port may move while it keeps its order and the room it has from each neighbor.
function portFits(sheet: PortSheet, end: End, at: number): boolean {
	const list = sheet.sides.get(`${end.box}:${end.side}`)!;
	if (at < PORT_MARGIN || at > sideLength(sheet, end) - PORT_MARGIN || nearDivider(sheet, end, at))
		return false;
	return list.every(
		(other) =>
			other === end ||
			(Math.sign(other.at - end.at) === Math.sign(other.at - at) &&
				Math.abs(other.at - at) >=
					Math.min(portGap(sheet, other, end), Math.abs(other.at - end.at)) - 0.5),
	);
}

function straightenNearJogs(sheet: PortSheet): void {
	const { ends } = sheet;
	const left = (item: number) => boxLeft(sheet, item);
	for (const end of ends) {
		if (end.end !== "source" || end.loop || !horizontal(end.side)) continue;
		const partner = partnerOf(ends, end);
		if (partner.box !== end.toward || !horizontal(partner.side) || partner.side === end.side)
			continue;
		const [x, y] = [left(end.box) + end.at, left(partner.box) + partner.at];
		if (Math.abs(x - y) < 0.5 || Math.abs(x - y) > 2 * SNAP) continue;
		if (portFits(sheet, partner, Math.round(x - left(partner.box))))
			partner.at = Math.round(x - left(partner.box));
		else if (portFits(sheet, end, Math.round(y - left(end.box))))
			end.at = Math.round(y - left(end.box));
	}
}

function portX(sheet: PortSheet, end: End): number {
	return boxLeft(sheet, end.box) + end.at;
}

function facingPorts({ ends, rowOf }: PortSheet, end: End): End[] {
	return ends.filter(
		(other) =>
			other.link !== end.link &&
			!other.loop &&
			other.side === (end.side === "top" ? "bottom" : "top") &&
			rowOf(other.box) === rowOf(end.box) + (end.side === "top" ? -1 : 1),
	);
}

function clearOfFacing(sheet: PortSheet, end: End, at: number): boolean {
	return facingPorts(sheet, end).every(
		(other) => Math.abs(portX(sheet, other) - (boxLeft(sheet, end.box) + at)) >= sheet.spacing.lane,
	);
}

// Move one port aside; failing that, slide every port of its side together.
function separatePort(sheet: PortSheet, end: End): boolean {
	const portStep = sheet.spacing.port;
	for (let shift = 4; shift <= 3 * portStep; shift += 4) {
		const at = [end.at + shift, end.at - shift].find(
			(candidate) => portFits(sheet, end, candidate) && clearOfFacing(sheet, end, candidate),
		);
		if (at === undefined) continue;
		end.at = at;
		return true;
	}
	const side = sheet.sides.get(`${end.box}:${end.side}`)!;
	const length = sideLength(sheet, end);
	for (let shift = 4; shift <= 3 * portStep; shift += 4)
		for (const delta of [shift, -shift]) {
			const moved = side.every(
				(other) =>
					other.at + delta >= PORT_MARGIN &&
					other.at + delta <= length - PORT_MARGIN &&
					(clearOfFacing(sheet, other, other.at + delta) || !clearOfFacing(sheet, other, other.at)),
			);
			if (!moved || !clearOfFacing(sheet, end, end.at + delta)) continue;
			for (const other of side) other.at += delta;
			return true;
		}
	return false;
}

// A port under or near the bottom port of another line, in the row above, would
// run along that line or hug it across the channel: it steps a clear lane aside.
function clearFacingPorts(sheet: PortSheet): void {
	for (const end of sheet.ends) {
		if (end.loop || end.side !== "top") continue;
		const near = facingPorts(sheet, end).filter(
			(other) => Math.abs(portX(sheet, other) - portX(sheet, end)) < sheet.spacing.lane,
		);
		// Move this port, or else the ports above it that it hugs.
		if (near.length > 0 && !separatePort(sheet, end))
			for (const other of near) separatePort(sheet, other);
	}
}

// A port on a divider moves off it, its partner alongside when the two face each other level.
function moveOffDividers(sheet: PortSheet): void {
	const { ends } = sheet;
	for (const end of ends) {
		if (horizontal(end.side) || !nearDivider(sheet, end, end.at)) continue;
		const partner = partnerOf(ends, end);
		const level = !end.loop && partner.at === end.at;
		for (let shift = 2; shift <= 2 * DIVIDER_CLEARANCE; shift += 2) {
			const at = [end.at + shift, end.at - shift].find(
				(candidate) =>
					portFits(sheet, end, candidate) && (!level || portFits(sheet, partner, candidate)),
			);
			if (at === undefined) continue;
			end.at = at;
			if (level) partner.at = at;
			break;
		}
	}
}

function sideNeeds(sheet: PortSheet): Map<number, { width: number; height: number }> {
	const needs = new Map<number, { width: number; height: number }>();
	for (const list of sheet.sides.values()) {
		const ordered = list.toSorted((a, b) => a.at - b.at);
		const need =
			2 * PORT_MARGIN +
			ordered.slice(1).reduce((sum, end, index) => sum + portGap(sheet, ordered[index]!, end), 0);
		const { box: item, side } = ordered[0]!;
		const known = needs.get(item) ?? { width: 0, height: 0 };
		needs.set(
			item,
			horizontal(side)
				? { ...known, width: Math.max(known.width, need) }
				: { ...known, height: Math.max(known.height, need) },
		);
	}
	return needs;
}
