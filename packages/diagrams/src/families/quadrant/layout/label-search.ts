import { type CanvasPoint as ScenePoint } from "@sketchi/drawing";
import { type Measured } from "../../measure-text";
import { type QuadrantDiagram, type QuadrantKey } from "../document";
import { LABEL_FONT, LABEL_WIDTH, wrapped } from "./text-metrics";

/** A dot's diameter, its surface ring included. */
const QUADRANT_DOT_SIZE = 12;

export interface QuadrantBox {
	readonly left: number;
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
}

export function boxAt(left: number, top: number, size: Measured): QuadrantBox {
	return { left, top, right: left + size.width, bottom: top + size.height };
}

export function overlaps(a: QuadrantBox, b: QuadrantBox, gap = 0): boolean {
	return (
		a.left < b.right + gap &&
		b.left < a.right + gap &&
		a.top < b.bottom + gap &&
		b.top < a.bottom + gap
	);
}

function inside(outer: QuadrantBox, inner: QuadrantBox): boolean {
	return (
		inner.left >= outer.left &&
		inner.top >= outer.top &&
		inner.right <= outer.right &&
		inner.bottom <= outer.bottom
	);
}

/** Whether a segment passes through a box, by Liang–Barsky clipping. */
export function quadrantSegmentHitsBox(
	from: ScenePoint,
	to: ScenePoint,
	box: QuadrantBox,
): boolean {
	if (
		Math.max(from.x, to.x) < box.left ||
		Math.min(from.x, to.x) > box.right ||
		Math.max(from.y, to.y) < box.top ||
		Math.min(from.y, to.y) > box.bottom
	)
		return false;
	let low = 0;
	let high = 1;
	const dx = to.x - from.x;
	const dy = to.y - from.y;
	for (const [p, q] of [
		[-dx, from.x - box.left],
		[dx, box.right - from.x],
		[-dy, from.y - box.top],
		[dy, box.bottom - from.y],
	] as const) {
		if (p === 0) {
			if (q < 0) return false;
			continue;
		}
		const t = q / p;
		if (p < 0) low = Math.max(low, t);
		else high = Math.min(high, t);
		if (low > high) return false;
	}
	return high - low > 1e-9;
}

export function quadrantSegmentsCross(
	a: ScenePoint,
	b: ScenePoint,
	c: ScenePoint,
	d: ScenePoint,
): boolean {
	const orient = (p: ScenePoint, q: ScenePoint, r: ScenePoint) =>
		(q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
	return orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0;
}

/** Each quadrant's box within a plot of this size, its origin at the plot's top-left. */
export function quadrantBoxes(size: number): Record<QuadrantKey, QuadrantBox> {
	const half = size / 2;
	return {
		topLeft: { left: 0, top: 0, right: half, bottom: half },
		topRight: { left: half, top: 0, right: size, bottom: half },
		bottomLeft: { left: 0, top: half, right: half, bottom: size },
		bottomRight: { left: half, top: half, right: size, bottom: size },
	};
}

/** Where a point sits in a plot of this size. */
export function quadrantPointPosition(
	point: { readonly x: number; readonly y: number },
	plot: QuadrantBox,
): ScenePoint {
	const size = plot.right - plot.left;
	return { x: plot.left + point.x * size, y: plot.top + (1 - point.y) * size };
}

/** Dots closer than this, rim to rim, read as one clump. */
const CLUMP_GAP = 6;

/**
 * Each dot's clump: dots chained rim to rim within a few pixels, which a reader
 * cannot tell apart. A leader may leave its clump across its neighbors' dots,
 * but crosses no other dot.
 */
export function quadrantDotClumps(
	centers: readonly ScenePoint[],
	gap: number = CLUMP_GAP,
): number[] {
	const parent = centers.map((_, index) => index);
	const find = (index: number): number => {
		while (parent[index] !== index) index = parent[index] = parent[parent[index]!]!;
		return index;
	};
	for (let first = 0; first < centers.length; first += 1)
		for (let second = first + 1; second < centers.length; second += 1) {
			const a = centers[first]!;
			const b = centers[second]!;
			if (Math.hypot(a.x - b.x, a.y - b.y) <= QUADRANT_DOT_SIZE + gap)
				parent[find(second)] = find(first);
		}
	return centers.map((_, index) => find(index));
}

export function dotBox(center: ScenePoint): QuadrantBox {
	const half = QUADRANT_DOT_SIZE / 2;
	return {
		left: center.x - half,
		top: center.y - half,
		right: center.x + half,
		bottom: center.y + half,
	};
}

/** How far a point lies from a box; 0 inside it. */
export function quadrantBoxDistance(box: QuadrantBox, point: ScenePoint): number {
	const dx = Math.max(box.left - point.x, 0, point.x - box.right);
	const dy = Math.max(box.top - point.y, 0, point.y - box.bottom);
	return Math.hypot(dx, dy);
}

/** The point on a box's outline nearest a point outside it. */
function nearestOnBox(box: QuadrantBox, point: ScenePoint): ScenePoint {
	return {
		x: Math.min(box.right, Math.max(box.left, point.x)),
		y: Math.min(box.bottom, Math.max(box.top, point.y)),
	};
}

function pointSegmentDistance(point: ScenePoint, from: ScenePoint, to: ScenePoint): number {
	const dx = to.x - from.x;
	const dy = to.y - from.y;
	const t = Math.max(
		0,
		Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / (dx * dx + dy * dy || 1)),
	);
	return Math.hypot(point.x - from.x - t * dx, point.y - from.y - t * dy);
}

/** The shortest distance between two segments. */
function segmentDistance(a: ScenePoint, b: ScenePoint, c: ScenePoint, d: ScenePoint): number {
	if (quadrantSegmentsCross(a, b, c, d)) return 0;
	return Math.min(
		pointSegmentDistance(a, c, d),
		pointSegmentDistance(b, c, d),
		pointSegmentDistance(c, a, b),
		pointSegmentDistance(d, a, b),
	);
}

/** Clear space between two texts, and between a text and a dot. */
export const TEXT_GAP = 3;

export const DOT_GAP = 2;

/** Labels keep this far from either divider, which always runs whole. */
export const DIVIDER_GAP = 3;

/** Leaders keep their far halves this far apart, so each reads as its own line. */
const LEADER_SPACING = 5;

/** In a plot too crowded for clean leaders, a leader may pass over a dot at this cost. */
export const LEADER_OVER_DOT_COST = 120;

/** Leaders reach at most this far; a label farther away no longer reads as its dot's. */
const LEADER_REACH = 300;

/** Spots beside a dot cost their rank; a clump's column, then a leader, cost more. */
export const COLUMN_COST = 20;

const LEADER_COST = 30;

/** A spot beside a dot that reads as another dot's waits behind every leader straight away in reach. */
const MISREAD_COST = LEADER_COST + LEADER_REACH;

/** Label spots beside a dot, in order of preference: right, left, above, below, then corners. */
export function besideDot(center: ScenePoint, text: Measured): QuadrantBox[] {
	const half = QUADRANT_DOT_SIZE / 2;
	const gap = half + 4;
	const corner = half + DOT_GAP + 1;
	const { x, y } = center;
	const { width, height } = text;
	return [
		boxAt(x + gap, y - height / 2, text),
		boxAt(x - gap - width, y - height / 2, text),
		boxAt(x - width / 2, y - half - DOT_GAP - 1 - height, text),
		boxAt(x - width / 2, y + half + DOT_GAP + 1, text),
		boxAt(x + corner, y - corner - height, text),
		boxAt(x - corner - width, y - corner - height, text),
		boxAt(x + corner, y + corner, text),
		boxAt(x - corner - width, y + corner, text),
	];
}

/** A label beside its dot keeps every other dot at least this much farther away. */
export const QUADRANT_NEAREST_MARGIN = 2;

/** How near a dot level with a label, or in line with it, reads as the label's own. */
const QUADRANT_PAIRING_REACH = 48;

/**
 * The other dot a label beside its own would read as. A reader pairs a label with a dot
 * level with its lines or in line under or over it, so a label off its own dot's row and
 * column misreads when another dot near it sits in one. A slack makes the test more lenient.
 */
export function quadrantMisreadDot(
	box: QuadrantBox,
	index: number,
	centers: readonly (ScenePoint | undefined)[],
	slack = 0,
): number | undefined {
	const own = centers[index];
	const radius = QUADRANT_DOT_SIZE / 2;
	if (
		!own ||
		(own.y + radius > box.top - slack && own.y - radius < box.bottom + slack) ||
		(own.x + radius > box.left - slack && own.x - radius < box.right + slack)
	)
		return undefined;
	// Another dot reads as the label's when its center sits within the label's lines, or under
	// or over the label clear of its ends, which may run past the text a reader sees.
	const level = (point: ScenePoint) => point.y > box.top + slack && point.y < box.bottom - slack;
	const inLine = (point: ScenePoint) =>
		point.x > box.left + radius + slack && point.x < box.right - radius - slack;
	const reach = QUADRANT_PAIRING_REACH - slack;
	const misread = centers.findIndex(
		(other, at) =>
			at !== index &&
			other !== undefined &&
			Math.hypot(other.x - own.x, other.y - own.y) >= 1 &&
			((level(other) && Math.max(box.left - other.x, other.x - box.right) <= reach) ||
				(inLine(other) && Math.max(box.top - other.y, other.y - box.bottom) <= reach)),
	);
	return misread === -1 ? undefined : misread;
}

/** A spot a label may take: beside its dot, or away from it on a leader. */
export interface LabelSpot {
	readonly box: QuadrantBox;
	readonly leader?: readonly [ScenePoint, ScenePoint];
	readonly cost: number;
	/** Other clumps' dots its leader passes over, in a plot too crowded for clean leaders. */
	readonly over: number;
	/** The box and its leader together, for a quick test that two spots are far apart. */
	readonly extent: QuadrantBox;
}

export function labelSpot(
	box: QuadrantBox,
	cost: number,
	leader?: readonly [ScenePoint, ScenePoint],
	over = 0,
): LabelSpot {
	const xs = [box.left, box.right, ...(leader ? [leader[0].x, leader[1].x] : [])];
	const ys = [box.top, box.bottom, ...(leader ? [leader[0].y, leader[1].y] : [])];
	return {
		box,
		cost,
		over,
		...(leader ? { leader } : {}),
		extent: {
			left: Math.min(...xs),
			top: Math.min(...ys),
			right: Math.max(...xs),
			bottom: Math.max(...ys),
		},
	};
}

export function spotsConflict(a: LabelSpot, b: LabelSpot): boolean {
	if (!overlaps(a.extent, b.extent, TEXT_GAP + 1)) return false;
	if (overlaps(a.box, b.box, TEXT_GAP)) return true;
	const padded = (box: QuadrantBox) => ({
		left: box.left - 1,
		top: box.top - 1,
		right: box.right + 1,
		bottom: box.bottom + 1,
	});
	if (a.leader && quadrantSegmentHitsBox(a.leader[0], a.leader[1], padded(b.box))) return true;
	if (b.leader && quadrantSegmentHitsBox(b.leader[0], b.leader[1], padded(a.box))) return true;
	if (!a.leader || !b.leader) return false;
	if (quadrantSegmentsCross(a.leader[0], a.leader[1], b.leader[0], b.leader[1])) return true;
	// Leaders that run alongside each other read as one line. Two may start close together,
	// fanning out of one clump, but their far halves keep apart.
	const trimmed = (leader: readonly [ScenePoint, ScenePoint]) => {
		const [from, to] = leader;
		return [{ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, to] as const;
	};
	const [p, q] = trimmed(a.leader);
	const [r, t] = trimmed(b.leader);
	if (
		Math.max(p.x, q.x) + LEADER_SPACING < Math.min(r.x, t.x) ||
		Math.max(r.x, t.x) + LEADER_SPACING < Math.min(p.x, q.x) ||
		Math.max(p.y, q.y) + LEADER_SPACING < Math.min(r.y, t.y) ||
		Math.max(r.y, t.y) + LEADER_SPACING < Math.min(p.y, q.y)
	)
		return false;
	return segmentDistance(p, q, r, t) < LEADER_SPACING;
}

/** Labels and names keep this far inside the plot's edge. */
const INSET = 6;

/** Leader lines start this far out from the dot, in rings this far apart. */
const LEADER_FIRST = 22;

const LEADER_STEP = 12;

const LEADER_ANGLES = 24;

/** A leader spot this many steps of 15° off the way out costs as much as one 9 px farther. */
const LEADER_TURN_COST = 9;

/** Displacements allowed per point while repairing a crowded placement, among its cheapest spots. */
const REPAIR_STEPS_PER_POINT = 6;

const REPAIR_SPOTS = 240;

/** Spots tried for a swap: this label takes one, and the one label it displaces moves. */
const SWAP_SPOTS = 48;

/** A chart still blocked after every tier repairs with this many times the budget. */
const THOROUGH_SCALE = 4;

/** The grid a last-resort label search steps over the plot on. */
const GRID_STEP = 8;

export interface PlanOptions {
	/** Points whose labels found no room last time; names keep farther from their dots. */
	readonly crowded?: ReadonlySet<number>;
	/** Leaders may pass over other dots and reach across the plot. */
	readonly relaxed?: boolean;
	readonly labelFont?: number;
	/** Search longer for a crowded chart's last few labels. */
	readonly thorough?: boolean;
	/** The spot checks spent so far, shared across plans; a plan past the limit stops searching. */
	readonly work?: Work;
}

export interface Work {
	spent: number;
	limit: number;
}

interface LeaderRoute {
	readonly leader: readonly [ScenePoint, ScenePoint];
	readonly over: number;
}

export interface LabelSearch {
	readonly diagram: QuadrantDiagram;
	readonly size: number;
	readonly crowded: ReadonlySet<number>;
	readonly relaxed: boolean;
	readonly thorough: boolean;
	readonly work: Work;
	readonly room: QuadrantBox;
	readonly centers: readonly ScenePoint[];
	readonly dots: readonly QuadrantBox[];
	readonly clumps: readonly number[];
	readonly texts: readonly Measured[];
	nameBoxes: readonly QuadrantBox[];
	readonly assigned: (LabelSpot | undefined)[];
	readonly beside: LabelSpot[][];
	readonly misread: LabelSpot[][];
	readonly near: LabelSpot[][];
	readonly every: (LabelSpot[] | undefined)[];
}

interface RepairCandidate {
	readonly spot: LabelSpot;
	readonly displaced: readonly number[];
}

export function startSearch(
	diagram: QuadrantDiagram,
	size: number,
	{ crowded, relaxed, labelFont, thorough, work }: Required<PlanOptions>,
): LabelSearch {
	const plot = { left: 0, top: 0, right: size, bottom: size };
	const centers = diagram.points.map((point) => quadrantPointPosition(point, plot));
	return {
		diagram,
		size,
		crowded,
		relaxed,
		thorough,
		work,
		room: {
			left: INSET,
			top: INSET,
			right: size - INSET,
			bottom: size - INSET,
		},
		centers,
		dots: centers.map(dotBox),
		clumps: quadrantDotClumps(centers),
		texts: diagram.points.map((point) =>
			wrapped(point.label, (LABEL_WIDTH * labelFont) / LABEL_FONT, labelFont),
		),
		nameBoxes: [],
		assigned: diagram.points.map(() => undefined),
		beside: [],
		misread: [],
		near: [],
		every: [],
	};
}

function exhausted(search: LabelSearch): boolean {
	return search.work.spent > search.work.limit;
}

// The dividers run whole through the plot, so no label may sit across one.
function crossesDivider(search: LabelSearch, box: QuadrantBox): boolean {
	const half = search.size / 2;
	return (
		(box.left < half + DIVIDER_GAP && box.right > half - DIVIDER_GAP) ||
		(box.top < half + DIVIDER_GAP && box.bottom > half - DIVIDER_GAP)
	);
}

/** Clear of the plot's edge, both dividers, every dot and every quadrant name. */
export function open(search: LabelSearch, box: QuadrantBox): boolean {
	search.work.spent += 1;
	return (
		inside(search.room, box) &&
		!crossesDivider(search, box) &&
		!search.dots.some((dot) => overlaps(box, dot, DOT_GAP)) &&
		!search.nameBoxes.some((name) => overlaps(box, name, TEXT_GAP))
	);
}

/**
 * A leader from a dot's rim to a point, and how many other clumps' dots it passes over:
 * none, unless the plot is too crowded for clean leaders. It never crosses a name.
 */
export function leaderTo(
	search: LabelSearch,
	index: number,
	end: ScenePoint,
): LeaderRoute | undefined {
	const center = search.centers[index]!;
	const rim = QUADRANT_DOT_SIZE / 2 + 1;
	const length = Math.hypot(end.x - center.x, end.y - center.y);
	if (length <= rim + 4) return undefined;
	const from = {
		x: center.x + ((end.x - center.x) * rim) / length,
		y: center.y + ((end.y - center.y) * rim) / length,
	};
	if (search.nameBoxes.some((name) => quadrantSegmentHitsBox(from, end, name))) return undefined;
	const over = search.dots.filter(
		(dot, at) =>
			search.clumps[at] !== search.clumps[index] &&
			quadrantSegmentHitsBox(from, end, {
				left: dot.left - 1,
				top: dot.top - 1,
				right: dot.right + 1,
				bottom: dot.bottom + 1,
			}),
	).length;
	return over && !search.relaxed ? undefined : { leader: [from, end], over };
}

// A label beside its dot must sit nearer that dot than any other, or it reads as the other's.
function nearestOwn(search: LabelSearch, index: number, box: QuadrantBox): boolean {
	const { centers } = search;
	const own = quadrantBoxDistance(box, centers[index]!);
	return centers.every(
		(other, at) =>
			at === index ||
			Math.hypot(other.x - centers[index]!.x, other.y - centers[index]!.y) < 1 ||
			quadrantBoxDistance(box, other) > own + QUADRANT_NEAREST_MARGIN,
	);
}

/** The direction away from the dots crowding a point, nearest ones weighing most. */
function away(search: LabelSearch, index: number): number {
	const center = search.centers[index]!;
	let x = 0;
	let y = 0;
	search.centers.forEach((other, at) => {
		const distance = Math.hypot(center.x - other.x, center.y - other.y);
		if (at === index || distance < 1e-6) return;
		x += (center.x - other.x) / distance / (distance + 1) ** 2;
		y += (center.y - other.y) / distance / (distance + 1) ** 2;
	});
	return x === 0 && y === 0 ? -Math.PI / 2 : Math.atan2(y, x);
}

// Every spot each label may take, cheapest first, none across a divider: beside its dot
// (rightward first), then on a leader, nearest first and straight away from the crowd.
// A spot beside the dot that reads as another dot's waits behind the short leaders.
// Leader spots are found only for a label that needs one.
export function listSpots(search: LabelSearch, columns: ReadonlyMap<number, LabelSpot>): void {
	const besides = search.diagram.points.map((_, index) =>
		besideDot(search.centers[index]!, search.texts[index]!).flatMap((box, rank) =>
			open(search, box) && nearestOwn(search, index, box)
				? [
						labelSpot(
							box,
							rank +
								(quadrantMisreadDot(box, index, search.centers) === undefined ? 0 : MISREAD_COST),
						),
					]
				: [],
		),
	);
	search.beside.push(...besides.map((spots) => spots.filter((spot) => spot.cost < MISREAD_COST)));
	search.misread.push(...besides.map((spots) => spots.filter((spot) => spot.cost >= MISREAD_COST)));
	// A clump of dots a reader cannot tell apart offers a tidier spot for each label: a column
	// on each side (or one side) of the clump, in the dots' top-to-bottom order, on leaders.
	search.near.push(...search.beside.map((list) => [...list]));
	for (const [index, spot] of columns) search.near[index] = [spot, ...search.near[index]!];
}

function farSpots(search: LabelSearch, index: number): LabelSpot[] {
	const center = search.centers[index]!;
	const text = search.texts[index]!;
	const start = away(search, index);
	const far: LabelSpot[] = [];
	for (
		let radius = LEADER_FIRST;
		radius <= (search.relaxed ? search.size : LEADER_REACH) && !exhausted(search);
		radius += LEADER_STEP
	)
		for (let step = 0; step < LEADER_ANGLES; step += 1) {
			const turn = Math.ceil(step / 2) * (step % 2 ? 1 : -1);
			const angle = start + (turn * 2 * Math.PI) / LEADER_ANGLES;
			const cos = Math.cos(angle);
			const sin = Math.sin(angle);
			const anchor = { x: center.x + radius * cos, y: center.y + radius * sin };
			// The box meets the anchor with the side facing the dot, centered on it or flush
			// with one end, so a label can still slip into a narrow band along an edge.
			const lefts =
				cos > 0.38
					? [anchor.x]
					: cos < -0.38
						? [anchor.x - text.width]
						: [anchor.x - text.width / 2, anchor.x, anchor.x - text.width];
			const tops =
				sin > 0.38
					? [anchor.y]
					: sin < -0.38
						? [anchor.y - text.height]
						: [anchor.y - text.height / 2, anchor.y, anchor.y - text.height];
			const cost = LEADER_COST + radius + LEADER_TURN_COST * Math.abs(turn);
			for (const [at, left] of lefts.entries())
				for (const [offset, top] of tops.entries()) {
					const box = boxAt(left, top, text);
					if (!open(search, box)) continue;
					const route = leaderTo(search, index, nearestOnBox(box, center));
					if (route)
						far.push(
							labelSpot(
								box,
								cost + (at || offset ? 2 : 0) + LEADER_OVER_DOT_COST * route.over,
								route.leader,
								route.over,
							),
						);
				}
		}
	return far.sort((a, b) => a.cost - b.cost);
}

function conflict(search: LabelSearch, a: LabelSpot, b: LabelSpot): boolean {
	search.work.spent += 1;
	return spotsConflict(a, b);
}

function spotsOf(search: LabelSearch, index: number): LabelSpot[] {
	return (search.every[index] ??= [
		...search.near[index]!,
		...[...search.misread[index]!, ...farSpots(search, index)].sort((a, b) => a.cost - b.cost),
	]);
}

function clashes(search: LabelSearch, index: number, spot: LabelSpot): number[] {
	return search.assigned.flatMap((other, at) =>
		at !== index && other && conflict(search, spot, other) ? [at] : [],
	);
}

function clearOf(search: LabelSearch, index: number, spot: LabelSpot): boolean {
	return search.assigned.every(
		(other, at) => at === index || !other || !conflict(search, spot, other),
	);
}

function firstClear(search: LabelSearch, index: number): LabelSpot | undefined {
	return (
		search.near[index]!.find((spot) => clearOf(search, index, spot)) ??
		spotsOf(search, index).find((spot) => clearOf(search, index, spot))
	);
}

// Most constrained label first: the one with the fewest clear spots beside its dot.
export function assignMostConstrained(search: LabelSearch): void {
	const waiting = new Set(
		search.diagram.points.flatMap((_, index) => (search.assigned[index] ? [] : [index])),
	);
	while (waiting.size && !exhausted(search)) {
		let best: { index: number; count: number } | undefined;
		for (const index of waiting) {
			const count = search.beside[index]!.filter((spot) => clearOf(search, index, spot)).length;
			if (!best || count < best.count) best = { index, count };
			if (count === 0) break;
		}
		waiting.delete(best!.index);
		search.assigned[best!.index] = firstClear(search, best!.index);
	}
}

// A label no clear spot holds takes a spot whose one displaced label moves to a clear spot
// of its own, when one exists. Otherwise it takes the spot that displaces the fewest
// others, which then find spots of their own; a label displaced again and again weighs more.
export function repairBlocked(search: LabelSearch): void {
	const { diagram, thorough } = search;
	const evictions = diagram.points.map(() => 0);
	const queue = diagram.points.flatMap((_, index) => (search.assigned[index] ? [] : [index]));
	for (
		let steps = 0;
		queue.length &&
		!exhausted(search) &&
		steps < (thorough ? THOROUGH_SCALE : 1) * REPAIR_STEPS_PER_POINT * diagram.points.length;
		steps += 1
	) {
		const index = queue.shift()!;
		const clear = firstClear(search, index);
		if (clear) {
			search.assigned[index] = clear;
			continue;
		}
		const reach = thorough ? THOROUGH_SCALE * REPAIR_SPOTS : REPAIR_SPOTS;
		const candidates = spotsOf(search, index)
			.slice(0, reach)
			.map((spot) => ({
				spot,
				displaced: clashes(search, index, spot),
			}));
		const swap = findSwap(search, index, candidates, reach);
		if (swap) {
			search.assigned[index] = swap.spot;
			search.assigned[swap.other] = swap.moved;
			continue;
		}
		const choice = leastDisplacing(candidates, evictions);
		if (!choice) continue;
		for (const at of choice.displaced) {
			search.assigned[at] = undefined;
			evictions[at] = evictions[at]! + 1;
			queue.push(at);
		}
		search.assigned[index] = choice.spot;
	}
}

function findSwap(
	search: LabelSearch,
	index: number,
	candidates: readonly RepairCandidate[],
	reach: number,
): { spot: LabelSpot; other: number; moved: LabelSpot } | undefined {
	const { assigned } = search;
	for (const { spot, displaced } of candidates.slice(
		0,
		search.thorough ? THOROUGH_SCALE * SWAP_SPOTS : SWAP_SPOTS,
	)) {
		if (exhausted(search)) break;
		if (displaced.length !== 1) continue;
		const other = displaced[0]!;
		const held = assigned[other];
		assigned[other] = undefined;
		assigned[index] = spot;
		const moved = spotsOf(search, other)
			.slice(0, reach)
			.find((alternative) => clearOf(search, other, alternative));
		assigned[index] = undefined;
		assigned[other] = held;
		if (moved) return { spot, other, moved };
	}
	return undefined;
}

function leastDisplacing(
	candidates: readonly RepairCandidate[],
	evictions: readonly number[],
): RepairCandidate | undefined {
	let choice: { candidate: RepairCandidate; weight: number } | undefined;
	for (const candidate of candidates) {
		const weight =
			candidate.displaced.reduce((sum, at) => sum + 1000 * (1 + evictions[at]!), 0) +
			candidate.spot.cost;
		if (!choice || weight < choice.weight) choice = { candidate, weight };
	}
	return choice?.candidate;
}

export function placeAnywhere(search: LabelSearch): void {
	const { room } = search;
	for (const index of search.diagram.points.keys()) {
		if (search.assigned[index]) continue;
		const center = search.centers[index]!;
		const text = search.texts[index]!;
		let best: LabelSpot | undefined;
		for (
			let top = room.top;
			top + text.height <= room.bottom && !exhausted(search);
			top += GRID_STEP
		)
			for (let left = room.left; left + text.width <= room.right; left += GRID_STEP) {
				const box = boxAt(left, top, text);
				const distance = quadrantBoxDistance(box, center);
				if ((best && distance + LEADER_COST >= best.cost) || !open(search, box)) continue;
				const route = leaderTo(search, index, nearestOnBox(box, center));
				if (!route) continue;
				const spot = labelSpot(
					box,
					LEADER_COST + distance + LEADER_OVER_DOT_COST * route.over,
					route.leader,
					route.over,
				);
				if (clearOf(search, index, spot) && (!best || spot.cost < best.cost)) best = spot;
			}
		if (best) search.assigned[index] = best;
	}
}
