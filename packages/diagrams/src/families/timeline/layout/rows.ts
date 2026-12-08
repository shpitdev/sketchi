import type { TimelineLayout } from "./anchors";
import { markerHalf, placeLane, type LaneRowLayout } from "./lane-placement";
import { breakLabel, insideSpan, type Spacing } from "./spacing";
import {
	BREAK_TICK_RUN,
	CONTINUATION_LENGTH,
	LABEL_BASE,
	MIN_BAR_WIDTH,
	MIN_MARKER_GAP,
} from "./timeline-metrics";

const AXIS_OVERHANG = 24;
/** A wrapped row ends at least this far past its last marker. */
const ROW_TAIL = MIN_MARKER_GAP / 2;

interface Row {
	readonly first: number;
	readonly last: number;
	/** Where the row's solid axis starts and ends, on the unwrapped axis. */
	readonly start: number;
	readonly end: number;
}

/** Where a row may end inside the gap after anchor `key`. */
interface Cut {
	readonly key: number;
	readonly low: number;
	readonly high: number;
	/** A cut in a broken gap ends the row past the whole break. */
	readonly broken: boolean;
}

export interface AxisPlan extends Spacing {
	/** The farthest position at or before each anchor. */
	readonly reachBefore: readonly number[];
	/** Where rows may end. */
	readonly cuts: readonly Cut[];
	/** Lanes whose phases all sit on tracks below the axis. */
	readonly belowAxis: ReadonlySet<number>;
}

export interface RowLayout {
	readonly row: Row;
	readonly localX: (key: number) => number;
	readonly breakX: (key: number) => number;
	readonly todayX: number | undefined;
	readonly lanes: readonly LaneRowLayout[];
	readonly axisStart: number;
	readonly axisEnd: number;
}

/** A break sits midway between the farthest earlier marker and the next one. */
function breakX({ x, reachBefore }: Pick<AxisPlan, "x" | "reachBefore">, key: number): number {
	return (reachBefore[key]! + x[key + 1]!) / 2;
}

/**
 * Rows wrap one continuous axis like lines of text. A row may end anywhere in
 * a gap that no span crosses, and the next row resumes at that same moment,
 * so the gap's length is split across the two rows and keeps its drawn
 * length. A row that ends in a break shows the whole break, with its
 * duration, before its dashed arrow. Cuts prefer breaks, then wide gaps.
 */
export function axisPlan(layout: TimelineLayout, { x, breaks }: Spacing): AxisPlan {
	const { anchors, items } = layout;
	const reachBefore = x.map((_, key) => Math.max(...x.slice(0, key + 1)));
	const reachAfter = x.map((_, key) => Math.min(...x.slice(key)));
	const cuts = anchors.slice(0, -1).flatMap((_, key): Cut[] => {
		if (insideSpan(layout, key)) return [];
		const high = reachAfter[key + 1]! - ROW_TAIL;
		if (breaks.has(key)) {
			const low =
				breakX({ x, reachBefore }, key) +
				breakLabel(layout, key).half +
				BREAK_TICK_RUN +
				ROW_TAIL / 2;
			return [{ key, low, high: Math.max(low, high), broken: true }];
		}
		const low = reachBefore[key]! + ROW_TAIL;
		return low <= high ? [{ key, low, high, broken: false }] : [];
	});
	// A marker dated outside a phase but drawn over its bar would read as part of
	// it. Then every phase on that lane moves to a track below the axis, so the
	// lane's bars stay together and no date moves. A marker dated inside its own
	// phase may sit on the bar.
	const belowAxis = new Set(
		items.flatMap((bar) => {
			if (!bar.span) return [];
			const right = x[bar.startKey]! + Math.max(MIN_BAR_WIDTH, x[bar.endKey]! - x[bar.startKey]!);
			return items.some(
				(point) =>
					!point.span &&
					point.lane === bar.lane &&
					(point.startKey < bar.startKey || point.startKey >= bar.endKey) &&
					x[point.startKey]! + markerHalf(point) > x[bar.startKey]! &&
					x[point.startKey]! - markerHalf(point) < right,
			)
				? [bar.lane]
				: [];
		}),
	);
	return { x, breaks, reachBefore, cuts, belowAxis };
}

/** Split the axis into `count` rows, or fewer when it runs out of cuts. */
export function planRows(
	{ anchors, unit }: TimelineLayout,
	{ x, cuts }: AxisPlan,
	count: number,
): Row[] {
	const length = x[x.length - 1]!;
	const rows: Row[] = [];
	let first = 0;
	let start = -AXIS_OVERHANG;
	for (let row = 1; row < count; row += 1) {
		const ideal = (length * row) / count;
		const choice = cuts
			.filter((cut) => cut.key >= first)
			.map((cut) => {
				const at = Math.min(cut.high, Math.max(cut.low, ideal));
				return {
					cut,
					at,
					cost:
						Math.abs(at - ideal) -
						(cut.broken ? unit : 0) -
						Math.min(cut.high - cut.low, 2 * unit) / 4,
				};
			})
			.toSorted((a, b) => a.cost - b.cost || a.cut.key - b.cut.key)[0];
		if (!choice) break;
		rows.push({ first, last: choice.cut.key, start, end: choice.at });
		first = choice.cut.key + 1;
		start = choice.at;
	}
	rows.push({ first, last: anchors.length - 1, start, end: Math.max(...x) + AXIS_OVERHANG });
	return rows;
}

/** Place every lane's labels on each row, with labels `labelBase` out from the axis. */
export function layoutRows(
	layout: TimelineLayout,
	plan: AxisPlan,
	rows: readonly Row[],
	labelBase = LABEL_BASE,
): RowLayout[] {
	const { items, todayKey } = layout;
	const laneCount = Math.max(1, layout.laneNames.length);
	return rows.map((row, rowIndex) => {
		const offset = row.start - (rowIndex > 0 ? CONTINUATION_LENGTH : 0);
		const localX = (key: number) => plan.x[key]! - offset;
		const todayX =
			todayKey !== undefined && todayKey >= row.first && todayKey <= row.last
				? localX(todayKey)
				: undefined;
		const lanes = Array.from({ length: laneCount }, (_, lane) =>
			placeLane(
				items.filter(
					(item) => item.lane === lane && item.startKey >= row.first && item.startKey <= row.last,
				),
				localX,
				todayX,
				plan.belowAxis.has(lane) ? 1 : 0,
				labelBase,
			),
		);
		return {
			row,
			localX,
			breakX: (key: number) => breakX(plan, key) - offset,
			todayX,
			lanes,
			axisStart: row.start - offset,
			axisEnd: row.end - offset,
		};
	});
}
