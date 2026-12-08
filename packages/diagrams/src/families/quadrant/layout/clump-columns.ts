import { type CanvasPoint as ScenePoint } from "@sketchi/drawing";
import { type Measured } from "../../measure-text";
import { boxAt, quadrantSegmentsCross, type QuadrantBox } from "./geometry";
import {
	COLUMN_COST,
	DIVIDER_GAP,
	LEADER_OVER_DOT_COST,
	labelSpot,
	spotsConflict,
	TEXT_GAP,
	type LabelSpot,
} from "./label-spots";

/**
 * Tops for boxes in one column near their preferred centers, in order: none
 * overlaps another, and all stay within [min, max] while there is room.
 */
function stackStarts(
	entries: readonly { readonly preferred: number; readonly size: number }[],
	min: number,
	max: number,
	gap: number,
	/** A band no box may overlap, such as a divider: a box that would is moved past it. */
	band?: { readonly low: number; readonly high: number },
): number[] {
	const across = (start: number, size: number) =>
		band !== undefined && start < band.high && start + size > band.low;
	const starts: number[] = [];
	let floor = min;
	for (const entry of entries) {
		let start = Math.max(entry.preferred - entry.size / 2, floor);
		if (across(start, entry.size)) start = band!.high;
		starts.push(start);
		floor = start + entry.size + gap;
	}
	let limit = max;
	for (let at = entries.length - 1; at >= 0; at -= 1) {
		let start = Math.min(starts[at]!, limit - entries[at]!.size);
		if (across(start, entries[at]!.size)) start = band!.low - entries[at]!.size;
		starts[at] = start;
		limit = start - gap;
	}
	return starts;
}

/** Columns of a clump's labels beside it, each on a leader, or undefined when none fits clear. */
export function clumpColumns(
	group: readonly number[],
	centers: readonly ScenePoint[],
	dots: readonly QuadrantBox[],
	texts: readonly Measured[],
	room: QuadrantBox,
	open: (box: QuadrantBox) => boolean,
	leaderTo: (
		index: number,
		end: ScenePoint,
	) => { leader: readonly [ScenePoint, ScenePoint]; over: number } | undefined,
	taken: readonly LabelSpot[],
	/** Leaders may pass over other clumps' dots. */
	overDots = false,
): Map<number, LabelSpot> | undefined {
	const byX = group.toSorted((a, b) => centers[a]!.x - centers[b]!.x || a - b);
	const divider = (room.top + room.bottom) / 2;
	const left = Math.min(...group.map((index) => dots[index]!.left));
	const right = Math.max(...group.map((index) => dots[index]!.right));
	const east = Math.ceil(byX.length / 2);
	const splits: [readonly number[], readonly number[]][] = [
		[byX.slice(0, byX.length - east), byX.slice(byX.length - east)],
		[[], byX],
		[byX, []],
	];
	for (const run of [16, 28, 44, 64, 96, 140, 200])
		for (const [westward, eastward] of splits) {
			const spots = new Map<number, LabelSpot>();
			let fits = true;
			for (const [side, column] of [
				[-1, westward],
				[1, eastward],
			] as const) {
				if (!column.length) continue;
				const ordered = column.toSorted((a, b) => centers[a]!.y - centers[b]!.y || a - b);
				const slots = () =>
					stackStarts(
						ordered.map((index) => ({ preferred: centers[index]!.y, size: texts[index]!.height })),
						room.top,
						room.bottom,
						TEXT_GAP + 1,
						{ low: divider - DIVIDER_GAP, high: divider + DIVIDER_GAP },
					).map((top, at) => {
						const text = texts[ordered[at]!]!;
						return boxAt(side > 0 ? right + run : left - run - text.width, top, text);
					});
				const end = (box: QuadrantBox) => ({
					x: side > 0 ? box.left : box.right,
					y: (box.top + box.bottom) / 2,
				});
				// Two leaders that cross swap their labels, which shortens both: repeat until none cross.
				for (let pass = 0; pass < 4 * ordered.length; pass += 1) {
					const boxes = slots();
					const crossing = ordered.flatMap((first, at) =>
						ordered
							.slice(at + 1)
							.flatMap((second, offset) =>
								quadrantSegmentsCross(
									centers[first]!,
									end(boxes[at]!),
									centers[second]!,
									end(boxes[at + 1 + offset]!),
								)
									? [[at, at + 1 + offset] as const]
									: [],
							),
					)[0];
					if (!crossing) break;
					const [first, second] = crossing;
					[ordered[first], ordered[second]] = [ordered[second]!, ordered[first]!];
				}
				const boxes = slots();
				for (const [at, index] of ordered.entries()) {
					const box = boxes[at]!;
					const route = open(box) ? leaderTo(index, end(box)) : undefined;
					const spot =
						route && (overDots || !route.over)
							? labelSpot(
									box,
									COLUMN_COST + LEADER_OVER_DOT_COST * route.over,
									route.leader,
									route.over,
								)
							: undefined;
					if (!spot || [...spots.values(), ...taken].some((other) => spotsConflict(spot, other))) {
						fits = false;
						break;
					}
					spots.set(index, spot);
				}
				if (!fits) break;
			}
			if (fits) return spots;
		}
	return undefined;
}
