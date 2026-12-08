import { boundLabelWidth } from "@sketchi/drawing";

import { timelineDurationCaption } from "../captions";
import type { BreakLabel, TimelineLayout } from "./anchors";
import { STEM_CLEARANCE } from "./lane-placement";
import {
	BREAK_FONT_SIZE,
	BREAK_TICK_RUN,
	DIAMOND_SIZE,
	MIN_BAR_WIDTH,
	MIN_MARKER_GAP,
	TEXT_WIDTH,
} from "./timeline-metrics";

/** A break's duration sits on the axis, with its ticks this far out from the text. */
const BREAK_LABEL_PAD = 6;
/** A break keeps at least this far from any marker's center. */
const BREAK_CLEARANCE = DIAMOND_SIZE / 2 + 7;
/** Each doubling of the time a break leaves out adds this share of a break. */
const BREAK_GROWTH = 0.5;
/** The longest break draws at most this multiple of the shortest. */
const MAX_BREAK_RATIO = 2;
/** A gap with this multiple of another's time draws at least VISIBLE_STEP longer. */
const VISIBLE_RATIO = 1.5;
const VISIBLE_STEP = 12;

export interface Spacing {
	/** Each anchor's position on the unwrapped axis. */
	readonly x: readonly number[];
	/** Gaps drawn as axis breaks, by the anchor they follow. */
	readonly breaks: ReadonlySet<number>;
}

/** A phase keeps its true length, so no break falls inside one unless nothing else fits. */
export function insideSpan(layout: TimelineLayout, key: number): boolean {
	return layout.items.some((item) => item.span && item.startKey <= key && item.endKey > key);
}

/** A break writes its duration on the axis between its two ticks. */
export function breakLabel(layout: TimelineLayout, key: number): BreakLabel {
	let label = layout.breakLabels.get(key);
	if (!label) {
		const text = timelineDurationCaption(layout.gaps[key]!);
		label = {
			text,
			half: boundLabelWidth(text, BREAK_FONT_SIZE, TEXT_WIDTH) / 2 + BREAK_LABEL_PAD,
		};
		layout.breakLabels.set(key, label);
	}
	return label;
}

/** Free axis a break needs between the markers either side of it. */
function breakRoom(layout: TimelineLayout, key: number): number {
	return 2 * (breakLabel(layout, key).half + BREAK_TICK_RUN + BREAK_CLEARANCE);
}

/** The least distance between two anchors. */
interface Constraint {
	readonly from: number;
	readonly to: number;
	readonly min: number;
}

/** A constraint's distance at scale `s`: `fixed + perScale * s`. */
interface Distance extends Constraint {
	readonly fixed: number;
	readonly perScale: number;
}

/** One dated spacing pass: its breaks grow while the scale settles. */
interface SpacingState {
	readonly layout: TimelineLayout;
	readonly breaks: Set<number>;
	readonly constraints: readonly Constraint[];
	/** How far apart simultaneous events fan out. */
	readonly tieStep: number;
	readonly comfortable: number;
	readonly target: number;
	readonly maxGap: number;
	readonly maxScale: number;
}

/**
 * Minimum distances: stems on a lane stay apart, bars stay visible. A stem
 * sits farther from the previous one than the next label's inset, so that
 * label always fits flagged rightward without covering an earlier stem.
 */
function spacingConstraints({ tones, items }: TimelineLayout): Constraint[] {
	return [
		...tones.flatMap((_, lane) =>
			items
				.filter((item) => item.lane === lane)
				.toSorted((a, b) => a.stemKey - b.stemKey)
				.flatMap((item, position, laneItems) => {
					const previous = laneItems[position - 1];
					return previous && previous.stemKey !== item.stemKey
						? [
								{
									from: previous.stemKey,
									to: item.stemKey,
									min: Math.max(MIN_MARKER_GAP, item.inset + STEM_CLEARANCE + 1),
								},
							]
						: [];
				}),
		),
		...items
			.filter((item) => item.span)
			// A marker may touch a bar's end, as a marker inside a bar sits on it.
			.map((item) => ({ from: item.startKey, to: item.endKey, min: MIN_BAR_WIDTH })),
	].filter((constraint) => constraint.to > constraint.from);
}

/**
 * Each anchor's position at `scale`. While the scale settles, every break is
 * one break length past the farthest earlier marker. `lengths` then sets each
 * one's final length, measured from its own moment.
 */
function placeAnchors(
	{ layout, breaks, tieStep }: SpacingState,
	scale: number,
	lengths?: ReadonlyMap<number, number>,
): number[] {
	const { anchors, breakLength } = layout;
	const placed = [0];
	let moment = 0;
	let reach = 0;
	layout.gaps.forEach((gap, key) => {
		const anchor = anchors[key + 1]!;
		if (anchor.tie > 0) placed.push(moment + anchor.tie * tieStep);
		else {
			moment = !breaks.has(key)
				? moment + gap * scale
				: lengths
					? Math.max(
							moment + lengths.get(key)!,
							reach + Math.max(breakLength, breakRoom(layout, key)),
						)
					: reach + breakLength;
			placed.push(moment);
		}
		reach = Math.max(reach, placed[key + 1]!);
	});
	return placed;
}

/** Distances are affine in the scale, so each constraint sets a minimum scale. */
function scaleDistances(state: SpacingState): Distance[] {
	const [at0, at1] = [placeAnchors(state, 0), placeAnchors(state, 1)];
	return state.constraints.map(({ from, to, min }) => {
		const fixed = at0[to]! - at0[from]!;
		return {
			from,
			to,
			min,
			fixed,
			perScale: at1[to]! - at0[to]! - (at1[from]! - at0[from]!),
		};
	});
}

/**
 * A crowded pair should not set the scale for the whole chronology: raised until
 * one close pair clears, the scale can draw nearly every other gap past a break's
 * length, so nearly every gap breaks. A pair raises the scale only as far as that
 * marks fewer gaps than leaving it crowded, where it takes a break of its own. So
 * the scale stops at the highest that marks the fewest gaps: those it draws past a
 * break's length, which break, and the pairs still too close, which each take one.
 */
function crowdCap(state: SpacingState): number {
	const { layout, breaks, comfortable, maxScale, maxGap } = state;
	const { gaps, breakLength } = layout;
	const measured = scaleDistances(state);
	const marksAt = (candidate: number) => {
		const broken = new Set(breaks);
		const breakPast = (limit: number) =>
			gaps.forEach((gap, key) => {
				if (gap * candidate > limit && !insideSpan(layout, key)) broken.add(key);
			});
		const crowded = () =>
			measured.filter(
				({ from, to, min, fixed, perScale }) =>
					fixed + perScale * candidate < min - 1e-6 &&
					!gaps.slice(from, to).some((_, offset) => broken.has(from + offset)),
			).length;
		breakPast(broken.size ? 2 * breakLength : maxGap);
		if (broken.size + crowded() > 0) breakPast(2 * breakLength);
		return broken.size - breaks.size + crowded();
	};
	const candidates = [
		...new Set([
			comfortable,
			...measured.flatMap(({ min, fixed, perScale }) =>
				perScale > 0 && fixed < min ? [Math.min(maxScale, (min - fixed) / perScale)] : [],
			),
		]),
	]
		.filter((candidate) => candidate >= comfortable)
		.toSorted((a, b) => b - a);
	let cap = candidates[0]!;
	let fewest = marksAt(cap);
	for (const candidate of candidates.slice(1)) {
		const marks = marksAt(candidate);
		if (marks < fewest) [cap, fewest] = [candidate, marks];
	}
	return cap;
}

/** Raise the scale for crowded neighbors, breaking gaps it would draw too long, until nothing changes. */
function settleScale(state: SpacingState): number {
	const { layout, breaks, comfortable, target, maxGap, maxScale } = state;
	const { gaps, breakLength } = layout;
	const cap = crowdCap(state);
	let scale = comfortable;
	for (;;) {
		const kept = gaps.reduce((sum, gap, key) => sum + (breaks.has(key) ? 0 : gap), 0);
		const relaxed =
			breaks.size && kept > 0
				? Math.min(
						comfortable * 2,
						Math.max(comfortable, (target - breaks.size * breakLength) / kept),
					)
				: comfortable;
		const measured = scaleDistances(state);
		const needed = Math.max(
			relaxed,
			...measured.map(({ min, fixed, perScale }) =>
				perScale > 0 && fixed < min ? Math.min(cap, (min - fixed) / perScale) : 0,
			),
		);
		scale = Math.min(needed, maxScale);
		// Once anything breaks, so does every gap a break would shorten by at
		// least its own length. Breaks then draw longer than any unbroken gap.
		const longest = breaks.size ? 2 * breakLength : maxGap;
		const added = gaps.flatMap((gap, key) =>
			!breaks.has(key) && gap * scale > longest && !insideSpan(layout, key) ? [key] : [],
		);
		// A neighbor still too close gets a break on the longest gap between
		// them instead of a silent stretch.
		for (const { from, to, min, fixed, perScale } of measured)
			if (fixed + perScale * scale < min - 1e-6) {
				const range = gaps
					.map((gap, key) => ({ gap, key }))
					.slice(from, to)
					.filter(({ gap, key }) => gap > 0 && !breaks.has(key));
				const widest = range.toSorted((a, b) => b.gap - a.gap || a.key - b.key)[0];
				if (widest) added.push(widest.key);
			}
		if (!added.length) break;
		for (const key of added) breaks.add(key);
	}
	return scale;
}

/**
 * Breaks draw on a log scale from the shortest gap a break compresses,
 * which draws as long as the longest unbroken gap, or one break length.
 * Each doubling of the time left out adds half that, and the longest
 * break draws at most twice the shortest. A break that only makes
 * room for crowded neighbors draws the base length.
 */
function breakLengths(
	{ layout, breaks }: SpacingState,
	scale: number,
): { readonly lengths: Map<number, number>; readonly compressed: readonly number[] } {
	const { gaps, breakLength } = layout;
	const base = Math.max(
		breakLength,
		...gaps.map((gap, key) => (breaks.has(key) || insideSpan(layout, key) ? 0 : gap * scale)),
	);
	const compressed = [...breaks].filter((key) => gaps[key]! * scale >= breakLength);
	const shortest = Math.min(...compressed.map((key) => gaps[key]!));
	const doublings = Math.log2(Math.max(...compressed.map((key) => gaps[key]!)) / shortest);
	const growth = Math.min(
		BREAK_GROWTH,
		doublings > 0 ? (MAX_BREAK_RATIO - 1) / doublings : Infinity,
	);
	const lengths = new Map(
		[...breaks].map((key) => [
			key,
			base * (1 + growth * Math.log2(Math.max(1, gaps[key]! / shortest))),
		]),
	);
	return { lengths, compressed };
}

/**
 * Then the gaps between moments are put in elapsed order: a gap with a
 * compressing break grows to the longest gap with less time in it, and
 * draws visibly longer than any with a third less. It shrinks the same
 * way below unbroken gaps with more time, as far as its break has room.
 * A gap stretched for crowded neighbors draws longer than its time at
 * scale, so it stays out of the order and its label says how short it is.
 */
function orderBrokenGaps(state: SpacingState, scale: number): number[] {
	const { anchors, gaps, momentKeys } = state.layout;
	const { breaks } = state;
	const { lengths, compressed } = breakLengths(state, scale);
	let x = placeAnchors(state, scale, lengths);
	const compressing = new Set(compressed);
	const segments = momentKeys.slice(1).flatMap((to, index) => {
		const from = momentKeys[index]!;
		const keys = gaps.slice(from, to).map((_, offset) => from + offset);
		const broken = keys.filter((key) => compressing.has(key)).at(-1);
		if (broken === undefined && keys.some((key) => breaks.has(key))) return [];
		return [{ from, to, elapsed: anchors[to]!.time - anchors[from]!.time, broken }];
	});
	const drawn = (segment: (typeof segments)[number]) => x[segment.to]! - x[segment.from]!;
	for (const segment of segments.toSorted((a, b) => a.elapsed - b.elapsed)) {
		if (segment.broken === undefined) continue;
		const { elapsed } = segment;
		const floor = Math.max(
			...segments.map((other) =>
				other.elapsed * VISIBLE_RATIO <= elapsed
					? drawn(other) + VISIBLE_STEP
					: other.elapsed < elapsed
						? drawn(other)
						: 0,
			),
		);
		const ceiling = Math.min(
			...segments.map((other) =>
				other.broken !== undefined
					? Infinity
					: other.elapsed >= elapsed * VISIBLE_RATIO
						? drawn(other) - VISIBLE_STEP
						: other.elapsed > elapsed
							? drawn(other)
							: Infinity,
			),
		);
		const target = Math.min(Math.max(drawn(segment), floor), ceiling);
		if (Math.abs(target - drawn(segment)) < 1e-9) continue;
		const key = segment.broken;
		const moment = anchors.findIndex((anchor) => anchor.time === anchors[key]!.time);
		lengths.set(key, x[key + 1]! - x[moment]! + target - drawn(segment));
		x = placeAnchors(state, scale, lengths);
	}
	return x;
}

/** Space the anchors; `forced` gaps break even when the scale could draw them. */
export function space(layout: TimelineLayout, forced: ReadonlySet<number>): Spacing {
	const { anchors, gaps, items, unit, dated } = layout;
	const breaks = new Set(forced);
	if (!dated) return { x: anchors.map((_, key) => key * unit), breaks };
	if (anchors.length < 2) return { x: anchors.map(() => 0), breaks };
	const total = gaps.reduce((sum, gap) => sum + gap, 0);
	const target = items.length * unit;
	const maxGap = 10 * unit;
	const comfortable = total > 0 ? target / total : 0;
	const constraints = spacingConstraints(layout);
	// Simultaneous events fan out right of their true position, so the next
	// moment is still measured from where this one really falls. A break
	// starts past every earlier marker on any lane, so all of them stay on
	// its near side.
	const tieStep = Math.max(MIN_MARKER_GAP, ...constraints.map((constraint) => constraint.min));
	// A phase cannot break, so its bar stops growing at twice an outsized gap.
	// Past that, neighbors too close to draw get a break between them.
	const longestSpan = Math.max(
		0,
		...items
			.filter((item) => item.span)
			.map((item) => anchors[item.endKey]!.time - anchors[item.startKey]!.time),
	);
	const maxScale = longestSpan > 0 ? Math.max(comfortable, (2 * maxGap) / longestSpan) : Infinity;
	const state: SpacingState = {
		layout,
		breaks,
		constraints,
		tieStep,
		comfortable,
		target,
		maxGap,
		maxScale,
	};
	const scale = settleScale(state);
	if (!breaks.size) return { x: placeAnchors(state, scale), breaks };
	return { x: orderBrokenGaps(state, scale), breaks };
}
