import type { Item } from "./anchors";
import {
	BAR_HEIGHT,
	BAR_TRACK_GAP,
	DIAMOND_SIZE,
	DOT_SIZE,
	LABEL_BASE,
	MIN_MARKER_GAP,
} from "./timeline-metrics";

export const BLOCK_GAP_X = 16;
const BLOCK_GAP_Y = 10;
export const STEM_CLEARANCE = 6;
/** A label keeps its stem at least this far inside its own edge. */
export const STEM_INSET = 10;
/** How much farther out a stacked bar's label may sit to stay on its own side. */
const STACKED_LABEL_BIAS = 120;

export interface Placement {
	readonly item: Item;
	readonly stemX: number;
	readonly side: -1 | 1;
	/** Distance from the axis to the label's near edge. */
	readonly near: number;
	readonly left: number;
	/** Where the stem leaves the marker or bar, measured from the axis. */
	readonly stemStart: number;
	readonly track: number;
}

export interface LaneRowLayout {
	readonly placements: readonly Placement[];
	readonly above: number;
	readonly below: number;
	readonly tracks: number;
}

interface Block {
	readonly left: number;
	readonly right: number;
	readonly near: number;
	readonly far: number;
}

interface PlacementStrategy {
	/** Leave the label two steps left room at the axis. */
	readonly lookahead: boolean;
	/** Cost, in pixels of shift, of covering an earlier stem beyond the adjacent one. */
	readonly coverPenalty: number;
}

const PLACEMENT_STRATEGIES: readonly PlacementStrategy[] = [
	{ lookahead: true, coverPenalty: 0 },
	{ lookahead: true, coverPenalty: 80 },
	{ lookahead: false, coverPenalty: 0 },
	{ lookahead: false, coverPenalty: 240 },
];

export function markerHalf(item: Item): number {
	return item.span
		? BAR_HEIGHT / 2
		: (item.event.kind === "milestone" ? DIAMOND_SIZE : DOT_SIZE) / 2;
}

/** The shallowest of a few deterministic greedy placements. */
export function placeLane(
	items: readonly Item[],
	localX: (key: number) => number,
	todayX: number | undefined,
	lowest: number,
	labelBase = LABEL_BASE,
): LaneRowLayout {
	let best: LaneRowLayout | undefined;
	for (const strategy of PLACEMENT_STRATEGIES) {
		const layout = placeLaneWith(items, localX, todayX, lowest, strategy, labelBase);
		if (!best || layout.above + layout.below < best.above + best.below) best = layout;
	}
	return best!;
}

interface LaneSheet {
	readonly localX: (key: number) => number;
	readonly todayX: number | undefined;
	readonly strategy: PlacementStrategy;
	readonly labelBase: number;
	readonly belowBase: number;
	readonly sorted: readonly Item[];
	readonly trackOf: ReadonlyMap<Item, number>;
	readonly blocks: Record<"-1" | "1", Block[]>;
	readonly stems: Record<"-1" | "1", { x: number; reach: number }[]>;
}

interface LabelFit {
	readonly item: Item;
	readonly stemX: number;
	readonly pending: readonly number[];
	readonly twoBack: Item | undefined;
	readonly lowestLeft: number;
	readonly highestLeft: number;
}

interface LabelSpot {
	readonly near: number;
	readonly left: number;
}

/**
 * Place one lane's labels right to left. A label must contain its stem, never
 * cover a placed stem, and never sit behind another label from the axis. It
 * may cover a stem still to be placed only while the other side stays clear
 * of that stem, so every later label can still succeed by moving farther out.
 */
function placeLaneWith(
	items: readonly Item[],
	localX: (key: number) => number,
	todayX: number | undefined,
	lowest: number,
	strategy: PlacementStrategy,
	labelBase = LABEL_BASE,
): LaneRowLayout {
	const { trackOf, tracks } = stackSpanTracks(items, lowest);
	const belowBase = labelBase + Math.max(0, tracks - 1) * (BAR_HEIGHT + BAR_TRACK_GAP);
	const sheet: LaneSheet = {
		localX,
		todayX,
		strategy,
		labelBase,
		belowBase,
		sorted: items.toSorted((a, b) => localX(b.stemKey) - localX(a.stemKey) || b.index - a.index),
		trackOf,
		blocks: { "-1": [], "1": [] },
		stems: { "-1": [], "1": [] },
	};
	const placements: Placement[] = [];
	let preferred: -1 | 1 = -1;
	sheet.sorted.forEach((item, position) => {
		const fit = labelFit(sheet, item, position);
		const { side, spot } = chooseSide(sheet, fit, preferred);
		placements.push(placeLabel(sheet, fit, side, spot));
		preferred = -side as -1 | 1;
	});
	const extent = (side: -1 | 1, base: number) =>
		Math.max(base, ...sheet.blocks[side].map((block) => block.far));
	return {
		placements,
		above: extent(-1, DIAMOND_SIZE / 2 + 6),
		below: extent(1, Math.max(DIAMOND_SIZE / 2, belowBase - labelBase + BAR_HEIGHT / 2) + 6),
		tracks,
	};
}

function stackSpanTracks(
	items: readonly Item[],
	lowest: number,
): { readonly trackOf: ReadonlyMap<Item, number>; readonly tracks: number } {
	const trackEnds: number[] = [];
	const trackOf = new Map<Item, number>();
	for (const item of items
		.filter((entry) => entry.span)
		.toSorted((a, b) => a.startKey - b.startKey)) {
		let track = trackEnds.findIndex((end, index) => index >= lowest && end <= item.startKey);
		if (track < 0) track = Math.max(lowest, trackEnds.length);
		while (trackEnds.length < track) trackEnds.push(-Infinity);
		trackEnds[track] = item.endKey;
		trackOf.set(item, track);
	}
	return { trackOf, tracks: trackEnds.length };
}

function stemOf({ localX }: LaneSheet, item: Item): number {
	return localX(item.stemKey);
}

function covers(
	block: { left: number; right: number },
	x: number,
	clearance = STEM_CLEARANCE,
): boolean {
	return x > block.left - clearance && x < block.right + clearance;
}

function labelFit(sheet: LaneSheet, item: Item, position: number): LabelFit {
	const { sorted } = sheet;
	const stemX = stemOf(sheet, item);
	return {
		item,
		stemX,
		pending: sorted.slice(position + 1).map((later) => stemOf(sheet, later)),
		// The label two steps left will likely share this side: leave it room at
		// the axis when possible, and prefer to share any shift from center.
		twoBack: sheet.strategy.lookahead ? sorted[position + 2] : undefined,
		lowestLeft: stemX - item.width + item.inset,
		highestLeft: stemX - item.inset,
	};
}

function roomCost(
	sheet: LaneSheet,
	{ twoBack }: LabelFit,
	left: number,
	near: number,
	base: number,
): number {
	if (!twoBack || near > base) return 0;
	const twoBackStem = stemOf(sheet, twoBack);
	if (twoBackStem + STEM_INSET + BLOCK_GAP_X > left) return 1000;
	return Math.max(0, twoBackStem + twoBack.width / 2 + BLOCK_GAP_X - left) / 2;
}

function clearSpot(
	sheet: LaneSheet,
	fit: LabelFit,
	side: -1 | 1,
	honorToday: boolean,
): LabelSpot | undefined {
	const { todayX, strategy, blocks, stems } = sheet;
	const { item, stemX, pending, twoBack, lowestLeft, highestLeft } = fit;
	const base = side < 0 ? sheet.labelBase : sheet.belowBase;
	const placed = blocks[side];
	const opposite = blocks[-side as -1 | 1];
	const placedStems = [
		...stems[side],
		...(honorToday && todayX !== undefined && Math.abs(todayX - stemX) >= MIN_MARKER_GAP / 2
			? [{ x: todayX, reach: Infinity }]
			: []),
	];
	const nears = [base, ...placed.map((block) => block.far + BLOCK_GAP_Y)]
		.filter((near) => near >= base)
		.toSorted((a, b) => a - b);
	const centered = stemX - item.width / 2;
	const lefts = [
		centered,
		lowestLeft,
		highestLeft,
		...placed.flatMap((block) => [
			block.right + BLOCK_GAP_X,
			block.left - BLOCK_GAP_X - item.width,
		]),
		...[...placedStems, ...pending.map((x) => ({ x, reach: 0 }))].flatMap((stem) => {
			const clearance = stem.reach === Infinity ? 3 * STEM_CLEARANCE : STEM_CLEARANCE;
			return [stem.x + clearance, stem.x - clearance - item.width];
		}),
		...(twoBack
			? [
					stemOf(sheet, twoBack) + STEM_INSET + BLOCK_GAP_X,
					stemOf(sheet, twoBack) + twoBack.width / 2 + BLOCK_GAP_X,
				]
			: []),
	].map((candidate) => Math.min(highestLeft, Math.max(lowestLeft, candidate)));
	for (const near of nears) {
		const far = near + item.height;
		const cost = (left: number) =>
			Math.abs(left - centered) +
			roomCost(sheet, fit, left, near, base) +
			strategy.coverPenalty *
				pending.slice(1).filter((x) => covers({ left, right: left + item.width }, x)).length;
		for (const left of lefts.toSorted((a, b) => cost(a) - cost(b) || a - b)) {
			const right = left + item.width;
			const box = { left, right };
			const clear =
				placed.every(
					(block) =>
						left >= block.right + BLOCK_GAP_X ||
						block.left >= right + BLOCK_GAP_X ||
						near >= block.far + BLOCK_GAP_Y ||
						block.near >= far + BLOCK_GAP_Y,
				) &&
				placed.every((block) => !covers(block, stemX) || block.near > near) &&
				// The Today line runs through every tier, so labels keep wider clear of it.
				placedStems.every(
					(stem) =>
						!covers(box, stem.x, stem.reach === Infinity ? 3 * STEM_CLEARANCE : STEM_CLEARANCE) ||
						stem.reach <= near,
				) &&
				pending.every((x) => !covers(box, x) || opposite.every((block) => !covers(block, x)));
			if (clear) return { near, left };
		}
	}
	return undefined;
}

function chooseSide(
	sheet: LaneSheet,
	fit: LabelFit,
	preferred: -1 | 1,
): { readonly side: -1 | 1; readonly spot: LabelSpot } {
	// A stacked bar sits below the axis; a label above would read as the upper bar's.
	const stacked = (sheet.trackOf.get(fit.item) ?? 0) > 0;
	const favored = stacked ? 1 : preferred;
	const score = (entry: { side: -1 | 1; spot: { near: number } }) =>
		entry.spot.near - (entry.side === favored ? (stacked ? STACKED_LABEL_BIAS : 1) : 0);
	const choose = (honorToday: boolean) =>
		([favored, -favored as -1 | 1] as const)
			.flatMap((side) => {
				const spot = clearSpot(sheet, fit, side, honorToday);
				return spot ? [{ side, spot }] : [];
			})
			.toSorted((a, b) => score(a) - score(b))[0];
	// Stem spacing guarantees an option: on a side where no label covers this
	// stem, flagged rightward beyond every placed label. Only Today may yield.
	const chosen = choose(true) ?? choose(false);
	if (!chosen) throw new Error(`Timeline label for "${fit.item.event.id}" has no clear placement.`);
	return chosen;
}

function placeLabel(
	sheet: LaneSheet,
	{ item, stemX }: LabelFit,
	side: -1 | 1,
	{ near, left }: LabelSpot,
): Placement {
	sheet.blocks[side].push({ left, right: left + item.width, near, far: near + item.height });
	sheet.stems[side].push({ x: stemX, reach: near });
	const track = sheet.trackOf.get(item) ?? 0;
	const trackOffset = track * (BAR_HEIGHT + BAR_TRACK_GAP);
	return {
		item,
		stemX,
		side,
		near,
		left,
		stemStart: side > 0 ? trackOffset + markerHalf(item) : markerHalf(item) - trackOffset,
		track,
	};
}
