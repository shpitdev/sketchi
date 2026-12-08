import {
	orderedTimelineEvents,
	parseTimelineDate,
	timelineLanes,
	type TimelineDate,
	type TimelineDiagram,
	type TimelineEvent,
} from "../document";
import {
	boundLabelWidth,
	estimateTextWidth,
	SKETCHI_DIAGRAM_PALETTE,
	balancedWrapToWidth,
} from "@sketchi/drawing";

import { timelineCaptions } from "../captions";
import { BLOCK_GAP_X, STEM_INSET } from "./lane-placement";
import {
	LANE_FONT_SIZE,
	MIN_MARKER_GAP,
	PART_GAP,
	TEXT_LINE_HEIGHT,
	TEXT_WIDTH,
} from "./timeline-metrics";

const CAPTION_FONT_SIZE = 14;
const LABEL_FONT_SIZE = 16;
const DESCRIPTION_FONT_SIZE = 13;
const CAPTION_SLACK = MIN_MARKER_GAP / 2 - 2;

export const MUTED_INK = SKETCHI_DIAGRAM_PALETTE.muted;
const LANE_TONES = [
	{ stroke: "", ink: "#6a4e5c", wash: "#efe6ec" },
	{ stroke: "#1f44c9", ink: "#1a39a8", wash: "#e6eafb" },
	{ stroke: "#1c7a4d", ink: "#15613c", wash: "#def0e5" },
	{ stroke: "#9a6a1f", ink: "#7a5216", wash: "#f6e8cf" },
] as const;

interface TextPart {
	readonly id: string;
	readonly text: string;
	readonly fontSize: number;
	readonly color: string;
	readonly width: number;
	readonly height: number;
}

export interface Item {
	readonly event: TimelineEvent;
	readonly index: number;
	readonly lane: number;
	readonly span: boolean;
	readonly startKey: number;
	readonly endKey: number;
	readonly stemKey: number;
	readonly inset: number;
	readonly parts: readonly TextPart[];
	readonly width: number;
	readonly height: number;
}

interface Anchor {
	readonly time: number;
	readonly tie: number;
}

function textPart(id: string, text: string, fontSize: number, color: string): TextPart {
	const wrapped = balancedWrapToWidth(text, TEXT_WIDTH, fontSize);
	return {
		id,
		text: wrapped,
		fontSize,
		color,
		width: Math.ceil(
			Math.max(
				estimateTextWidth(wrapped, fontSize),
				boundLabelWidth(wrapped, fontSize, TEXT_WIDTH),
			),
		),
		height: Math.ceil(wrapped.split("\n").length * fontSize * TEXT_LINE_HEIGHT),
	};
}

function median(values: readonly number[]): number {
	const sorted = values.toSorted((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function widestMiddle(from: number, to: number, taken: readonly number[]): number {
	const stops = [from, ...taken.filter((at) => at > from && at < to), to].toSorted((a, b) => a - b);
	let best = { from, to: from };
	for (const [index, at] of stops.slice(1).entries())
		if (at - stops[index]! > best.to - best.from) best = { from: stops[index]!, to: at };
	return (best.from + best.to) / 2;
}

interface Tone {
	readonly stroke: string;
	readonly ink: string;
	readonly wash: string;
}

export interface BreakLabel {
	readonly text: string;
	readonly half: number;
}

export interface TimelineLayout {
	readonly dated: boolean;
	readonly laneNames: readonly string[];
	readonly tones: readonly Tone[];
	readonly anchors: readonly Anchor[];
	readonly items: readonly Item[];
	readonly todayKey: number | undefined;
	readonly gaps: readonly number[];
	readonly unit: number;
	readonly breakLength: number;
	readonly momentKeys: readonly number[];
	readonly breakLabels: Map<number, BreakLabel>;
	readonly header: string | undefined;
	readonly todayCaption: string | undefined;
	readonly laneLabelWidth: number;
}

interface AnchoredEvent {
	readonly event: TimelineEvent;
	readonly index: number;
	readonly span: boolean;
	readonly start: number;
	readonly end: number | undefined;
	readonly stem: number;
}

function anchorKey(anchorKeys: Anchor[], anchor: Anchor): number {
	const found = anchorKeys.findIndex(
		(entry) => entry.time === anchor.time && entry.tie === anchor.tie,
	);
	if (found >= 0) return found;
	anchorKeys.push(anchor);
	return anchorKeys.length - 1;
}

function nextTie(
	ties: Map<string, number>,
	taken: Map<string, number[]>,
	lane: string,
	at: number,
): number {
	const tieKey = `${lane}\u0000${at}`;
	const tie = ties.get(tieKey) ?? 0;
	ties.set(tieKey, tie + 1);
	taken.set(lane, [...(taken.get(lane) ?? []), at]);
	return tie;
}

function anchorEvents(
	events: readonly TimelineEvent[],
	dated: boolean,
	todayDate: TimelineDate | undefined,
	anchorKeys: Anchor[],
): AnchoredEvent[] {
	const ties = new Map<string, number>();
	const taken = new Map<string, number[]>();
	return [false, true]
		.flatMap((spans) =>
			events.flatMap((event, index) => {
				const span = event.end !== undefined;
				if (span !== spans) return [];
				const start = dated ? parseTimelineDate(event.date!)! : undefined;
				const end = event.end === undefined ? undefined : parseTimelineDate(event.end)!;
				const time = start ? start.start : (event.order ?? index);
				const lane = event.lane ?? "";
				const midpoint = end ? (time + end.end) / 2 : time;
				const today = todayDate && end && todayDate.start > time && todayDate.start < end.end;
				const stemTime =
					end && (today || ties.has(`${lane}\u0000${midpoint}`))
						? widestMiddle(time, end.end, [
								...(taken.get(lane) ?? []),
								...(today ? [todayDate.start] : []),
							])
						: midpoint;
				const stem = anchorKey(anchorKeys, {
					time: stemTime,
					tie: nextTie(ties, taken, lane, stemTime),
				});
				return [
					{
						event,
						index,
						span,
						start: span ? anchorKey(anchorKeys, { time, tie: 0 }) : stem,
						end: end ? anchorKey(anchorKeys, { time: end.end, tie: 0 }) : undefined,
						stem,
					},
				];
			}),
		)
		.toSorted((a, b) => a.index - b.index);
}

export function timelineLayout(input: TimelineDiagram): TimelineLayout {
	const events = orderedTimelineEvents(input);
	const captions = timelineCaptions(input);
	const laneNames = timelineLanes(input);
	const tones = (laneNames.length ? laneNames : [""]).map((_, lane) => {
		const tone = LANE_TONES[lane % LANE_TONES.length]!;
		return { ...tone, stroke: tone.stroke || input.style.accentColor };
	});
	const dated = events[0]?.date !== undefined;

	const anchorKeys: Anchor[] = [];
	const todayDate = input.today === undefined ? undefined : parseTimelineDate(input.today);
	const rawItems = anchorEvents(events, dated, todayDate, anchorKeys);
	const todayRawKey = todayDate
		? anchorKey(anchorKeys, { time: todayDate.start, tie: 0 })
		: undefined;
	const order = anchorKeys
		.map((anchor, key) => ({ anchor, key }))
		.toSorted((a, b) => a.anchor.time - b.anchor.time || a.anchor.tie - b.anchor.tie);
	const rank = new Map(order.map((entry, position) => [entry.key, position]));
	const anchors = order.map((entry) => entry.anchor);

	const items: Item[] = rawItems.map((raw) => {
		const tone = tones[raw.event.lane ? laneNames.indexOf(raw.event.lane) : 0]!;
		const id = `event:${raw.event.id}`;
		const caption = captions.events.get(raw.event.id);
		const parts = [
			...(caption ? [textPart(`date:${id}`, caption, CAPTION_FONT_SIZE, tone.ink)] : []),
			textPart(`label:${id}`, raw.event.label, LABEL_FONT_SIZE, SKETCHI_DIAGRAM_PALETTE.ink),
			...(raw.event.description
				? [textPart(`description:${id}`, raw.event.description, DESCRIPTION_FONT_SIZE, MUTED_INK)]
				: []),
		];
		return {
			event: raw.event,
			index: raw.index,
			lane: raw.event.lane ? laneNames.indexOf(raw.event.lane) : 0,
			span: raw.span,
			startKey: rank.get(raw.start)!,
			endKey: rank.get(raw.end ?? raw.start)!,
			stemKey: rank.get(raw.stem)!,
			inset: Math.max(STEM_INSET, (caption ? parts[0]!.width : 0) / 2 - CAPTION_SLACK),
			parts,
			width: Math.max(...parts.map((part) => part.width)),
			height: parts.reduce((sum, part) => sum + part.height, 0) + PART_GAP * (parts.length - 1),
		};
	});
	const todayKey = todayRawKey === undefined ? undefined : rank.get(todayRawKey);

	const unit = Math.min(
		128,
		Math.max(72, Math.round((median(items.map((item) => item.width)) + BLOCK_GAP_X) / 2 + 8)),
	);
	const gaps = anchors.slice(1).map((anchor, key) => anchor.time - anchors[key]!.time);
	const momentKeys = [
		...new Set(
			items
				.flatMap((item) => [item.startKey, item.endKey])
				.map((key) => anchors.findIndex((anchor) => anchor.time === anchors[key]!.time)),
		),
	].toSorted((a, b) => a - b);
	return {
		dated,
		laneNames,
		tones,
		anchors,
		items,
		todayKey,
		gaps,
		unit,
		breakLength: 1.5 * unit,
		momentKeys,
		breakLabels: new Map(),
		header: captions.header,
		todayCaption: captions.today,
		laneLabelWidth: laneNames.length
			? Math.max(...laneNames.map((name) => boundLabelWidth(name, LANE_FONT_SIZE, 160))) + 20
			: 0,
	};
}
