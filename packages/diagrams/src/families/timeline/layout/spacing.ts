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

const BREAK_LABEL_PAD = 6;
const BREAK_CLEARANCE = DIAMOND_SIZE / 2 + 7;
const BREAK_GROWTH = 0.5;
const MAX_BREAK_RATIO = 2;
const VISIBLE_RATIO = 1.5;
const VISIBLE_STEP = 12;

export interface Spacing {
	readonly x: readonly number[];
	readonly breaks: ReadonlySet<number>;
}

export function insideSpan(layout: TimelineLayout, key: number): boolean {
	return layout.items.some((item) => item.span && item.startKey <= key && item.endKey > key);
}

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

function breakRoom(layout: TimelineLayout, key: number): number {
	return 2 * (breakLabel(layout, key).half + BREAK_TICK_RUN + BREAK_CLEARANCE);
}

interface Constraint {
	readonly from: number;
	readonly to: number;
	readonly min: number;
}

interface Distance extends Constraint {
	readonly fixed: number;
	readonly perScale: number;
}

interface SpacingState {
	readonly layout: TimelineLayout;
	readonly breaks: Set<number>;
	readonly constraints: readonly Constraint[];
	readonly tieStep: number;
	readonly comfortable: number;
	readonly target: number;
	readonly maxGap: number;
	readonly maxScale: number;
}

/**
 * A stem sits farther from the previous one than the next label's inset, so that label
 * always fits flagged rightward without covering an earlier stem.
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
			.map((item) => ({ from: item.startKey, to: item.endKey, min: MIN_BAR_WIDTH })),
	].filter((constraint) => constraint.to > constraint.from);
}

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
		const longest = breaks.size ? 2 * breakLength : maxGap;
		const added = gaps.flatMap((gap, key) =>
			!breaks.has(key) && gap * scale > longest && !insideSpan(layout, key) ? [key] : [],
		);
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
	const tieStep = Math.max(MIN_MARKER_GAP, ...constraints.map((constraint) => constraint.min));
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
