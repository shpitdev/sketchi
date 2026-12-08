import { type CanvasPoint as ScenePoint } from "@sketchi/drawing";
import { type Measured } from "../../measure-text";
import { type QuadrantDiagram, type QuadrantKey } from "../document";
import { clumpColumns } from "./clump-columns";
import * as geometry from "./geometry";
import { type QuadrantBox } from "./geometry";
import * as labelSpots from "./label-spots";
import { type LabelSpot } from "./label-spots";
import { placeName } from "./place-names";
import { LABEL_FONT, LABEL_WIDTH, wrapped } from "./text-metrics";

// Vitest's module runner reads every named import through a getter. The label search calls these
// helpers millions of times, so they are bound once here; quadrant-fuzz runs twice as long without.
const {
	boxAt,
	dotBox,
	inside,
	nearestOnBox,
	overlaps,
	QUADRANT_DOT_SIZE,
	quadrantBoxDistance,
	quadrantBoxes,
	quadrantDotClumps,
	quadrantPointPosition,
	quadrantSegmentHitsBox,
} = geometry;
const {
	besideDot,
	DIVIDER_GAP,
	DOT_GAP,
	LEADER_COST,
	LEADER_OVER_DOT_COST,
	LEADER_REACH,
	labelSpot,
	MISREAD_COST,
	QUADRANT_NEAREST_MARGIN,
	quadrantMisreadDot,
	spotsConflict,
	TEXT_GAP,
} = labelSpots;

/** Labels and names keep this far inside the plot's edge. */
const INSET = 6;
/** Leader lines start this far out from the dot, in rings this far apart. */
const LEADER_FIRST = 22;
const LEADER_STEP = 12;
const LEADER_ANGLES = 24;
/** Dots this close, rim to rim, form a cluster whose labels a long search stacks in columns. */
const CLUSTER_GAP = 40;
/** A clump this large labels every dot on a leader. */
const CLUMP_LEADERS = 4;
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

interface PlacedLabel {
	readonly text: Measured;
	readonly box: QuadrantBox;
	/** From the dot's rim to the label, when the label sits away from its dot. */
	readonly leader?: readonly [ScenePoint, ScenePoint];
}

export interface QuadrantPlan {
	readonly size: number;
	readonly names: Record<QuadrantKey, { readonly text: Measured; readonly box: QuadrantBox }>;
	readonly labels: readonly PlacedLabel[];
	readonly labelFont: number;
	readonly leaders: number;
	/** Labels no position could hold clear; drawn beside their dot anyway. */
	readonly blocked: number;
	readonly blockedPoints: readonly number[];
	/** Leaders that pass over another clump's dot. */
	readonly overDots: number;
	/** Points in clumps large enough to label on leaders, which a larger plot rarely spreads. */
	readonly clumped: number;
	/** Names no position could keep clear of every dot. */
	readonly covered: number;
}

interface PlanOptions {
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

interface LabelSearch {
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

export function planLayout(
	diagram: QuadrantDiagram,
	size: number,
	{
		crowded = new Set(),
		relaxed = false,
		labelFont = LABEL_FONT,
		thorough = false,
		work = { spent: 0, limit: Number.POSITIVE_INFINITY },
	}: PlanOptions = {},
): QuadrantPlan {
	const search = startSearch(diagram, size, { crowded, relaxed, labelFont, thorough, work });
	const columns = placeClumpColumns(search);
	const { names, covered } = placeNames(search, columns);
	listSpots(search, columns);
	assignMostConstrained(search);
	repairBlocked(search);
	// Searching longer, a label still blocked takes the nearest clear spot anywhere in the plot.
	if (thorough) placeAnywhere(search);
	return finishPlan(search, names, covered, labelFont);
}

function startSearch(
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
function open(search: LabelSearch, box: QuadrantBox): boolean {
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
function leaderTo(search: LabelSearch, index: number, end: ScenePoint): LeaderRoute | undefined {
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

// A clump of dots a reader cannot tell apart labels them first, in a tidy column on each
// side (or one side) of the clump, in the dots' top-to-bottom order, on leaders; the
// quadrant names then find room clear of those columns.
function placeClumpColumns(search: LabelSearch): Map<number, LabelSpot> {
	const columns = new Map<number, LabelSpot>();
	// Searching longer, a looser cluster stacks its labels in columns too.
	const columnGroups = new Map<number, number[]>();
	(search.thorough ? quadrantDotClumps(search.centers, CLUSTER_GAP) : search.clumps).forEach(
		(clump, index) => columnGroups.set(clump, [...(columnGroups.get(clump) ?? []), index]),
	);
	for (const group of columnGroups.values()) {
		if (group.length < CLUMP_LEADERS) continue;
		const column = clumpColumns(
			group,
			search.centers,
			search.dots,
			search.texts,
			search.room,
			(box) => open(search, box),
			(index, end) => leaderTo(search, index, end),
			[...columns.values()],
			search.relaxed,
		);
		for (const [index, spot] of column ?? []) {
			columns.set(index, spot);
			search.assigned[index] = spot;
		}
	}
	return columns;
}

function placeNames(
	search: LabelSearch,
	columns: Map<number, LabelSpot>,
): { readonly names: QuadrantPlan["names"]; readonly covered: number } {
	const quadrants = quadrantBoxes(search.size);
	let covered = 0;
	const names = Object.fromEntries(
		(Object.keys(quadrants) as QuadrantKey[]).map((key) => {
			const placed = placeName(
				search.diagram.quadrants[key],
				key,
				quadrants[key],
				search.dots,
				search.crowded,
				[...columns.values()],
			);
			if (!placed.clear) covered += 1;
			return [key, { text: placed.text, box: placed.box }];
		}),
	) as QuadrantPlan["names"];
	search.nameBoxes = Object.values(names).map((name) => name.box);
	// A name with no room clear of a clump's column keeps its spot; that column's labels find others.
	for (const [index, spot] of columns)
		if (search.nameBoxes.some((name) => spotsConflict(spot, labelSpot(name, 0)))) {
			columns.delete(index);
			search.assigned[index] = undefined;
		}
	return { names, covered };
}

// Every spot each label may take, cheapest first, none across a divider: beside its dot
// (rightward first), then on a leader, nearest first and straight away from the crowd.
// A spot beside the dot that reads as another dot's waits behind the short leaders.
// Leader spots are found only for a label that needs one.
function listSpots(search: LabelSearch, columns: ReadonlyMap<number, LabelSpot>): void {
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
function assignMostConstrained(search: LabelSearch): void {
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
function repairBlocked(search: LabelSearch): void {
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

function placeAnywhere(search: LabelSearch): void {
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

function finishPlan(
	search: LabelSearch,
	names: QuadrantPlan["names"],
	covered: number,
	labelFont: number,
): QuadrantPlan {
	const { assigned, centers, texts } = search;
	const members = new Map<number, number[]>();
	search.clumps.forEach((clump, index) =>
		members.set(clump, [...(members.get(clump) ?? []), index]),
	);
	const blockedPoints = assigned.flatMap((spot, index) => (spot ? [] : [index]));
	const labels = assigned.map((spot, index): PlacedLabel => {
		const text = texts[index]!;
		if (!spot) return { text, box: besideDot(centers[index]!, text)[0]! };
		return spot.leader ? { text, box: spot.box, leader: spot.leader } : { text, box: spot.box };
	});
	return {
		size: search.size,
		names,
		labels,
		labelFont,
		leaders: labels.filter((label) => label.leader).length,
		blocked: blockedPoints.length,
		blockedPoints,
		overDots: assigned.filter((spot) => spot && spot.over > 0).length,
		clumped: [...members.values()]
			.filter((group) => group.length >= CLUMP_LEADERS)
			.reduce((sum, group) => sum + group.length, 0),
		covered,
	};
}
