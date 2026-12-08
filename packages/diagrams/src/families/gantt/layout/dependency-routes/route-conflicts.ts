import { collinear } from "../../../orthogonal-routes/search-grid";
import { routeHead, routeSegments } from "../../../orthogonal-routes/route-orthogonal";
import type {
	RouteDirection,
	RoutePoint,
	RouteSegment,
} from "../../../orthogonal-routes/route-types";
import type { Box } from "../chart-plan";

export const HEAD_CLEARANCE = 6;
export const HEAD_KEEP_OUT = 40;

const CONFLICT_HEAD = 12;
export const CONFLICT_MARGIN = 4.5;
const CONFLICT_GAP = 2;

export function conflictHead(points: readonly RoutePoint[], strictly = false): Box {
	const side = !strictly && Math.abs(points.at(-1)!.y - points.at(-2)!.y) < 0.01;
	return routeHead(points, side ? HEAD_KEEP_OUT : CONFLICT_HEAD, CONFLICT_MARGIN);
}

export function doublesBack(points: readonly RoutePoint[]): boolean {
	const headings = new Set<RouteDirection>();
	for (const run of routeSegments(points)) {
		const direction = routeDirection(run);
		if (headings.has(((direction + 2) % 4) as RouteDirection)) return true;
		headings.add(direction);
	}
	return false;
}

function sharedEnd(a: readonly RoutePoint[], b: readonly RoutePoint[]): boolean {
	const [end, other] = [a.at(-1)!, b.at(-1)!];
	return Math.hypot(end.x - other.x, end.y - other.y) < 0.01;
}

export function routeConflicts(
	a: readonly RoutePoint[],
	b: readonly RoutePoint[],
	kin: { readonly leaving: boolean; readonly arriving: boolean },
	strictly = false,
): number {
	const head = conflictHead(b, strictly);
	const runs = routeSegments(a);
	const others = routeSegments(b);
	const trunk = kin.leaving && collinear(runs[0]!.from, runs[0]!.to, others[0]);
	const arrowhead = trunk ? conflictHead(b, true) : head;
	const joint = kin.arriving && sharedEnd(a, b);
	let count = 0;
	runs.forEach((run, index) => {
		const last = index === runs.length - 1;
		if (!(joint && last) && segmentEnters(run, index === 0 ? arrowhead : head)) count += 1;
		others.forEach((other, at) => {
			const shared =
				(kin.leaving && index === 0 && at === 0) ||
				(kin.arriving && index === runs.length - 1 && at === others.length - 1);
			if (!shared && runsBeside(run.from, run.to, other, CONFLICT_GAP) && overlapOf(run, other) > 1)
				count += 1;
		});
	});
	return count;
}

function overlapOf(a: RouteSegment, b: RouteSegment): number {
	const horizontal = Math.abs(a.from.y - a.to.y) < 0.01;
	const span = (run: RouteSegment) =>
		horizontal
			? [Math.min(run.from.x, run.to.x), Math.max(run.from.x, run.to.x)]
			: [Math.min(run.from.y, run.to.y), Math.max(run.from.y, run.to.y)];
	const [aLow, aHigh] = span(a);
	const [bLow, bHigh] = span(b);
	return Math.min(aHigh!, bHigh!) - Math.max(aLow!, bLow!);
}

export function routeDirection({ from, to }: RouteSegment): RouteDirection {
	if (Math.abs(from.y - to.y) < 0.01) return to.x > from.x ? 0 : 2;
	return to.y > from.y ? 1 : 3;
}

export function runsCross(a: RouteSegment, b: RouteSegment): boolean {
	const horizontal = (run: RouteSegment) => Math.abs(run.from.y - run.to.y) < 0.01;
	if (horizontal(a) === horizontal(b)) return false;
	const [level, upright] = horizontal(a) ? [a, b] : [b, a];
	const x = upright.from.x;
	const y = level.from.y;
	return (
		x > Math.min(level.from.x, level.to.x) + 0.01 &&
		x < Math.max(level.from.x, level.to.x) - 0.01 &&
		y > Math.min(upright.from.y, upright.to.y) + 0.01 &&
		y < Math.max(upright.from.y, upright.to.y) - 0.01
	);
}

export function segmentEnters(segment: RouteSegment, box: Box): boolean {
	const { from, to } = segment;
	return (
		Math.max(from.x, to.x) > box.left &&
		Math.min(from.x, to.x) < box.right &&
		Math.max(from.y, to.y) > box.top &&
		Math.min(from.y, to.y) < box.bottom
	);
}

export function runsBeside(
	from: RoutePoint,
	to: RoutePoint,
	segment: RouteSegment,
	gap: number,
): boolean {
	const horizontal = Math.abs(from.y - to.y) < 0.01;
	if (horizontal !== Math.abs(segment.from.y - segment.to.y) < 0.01) return false;
	const offset = horizontal ? Math.abs(from.y - segment.from.y) : Math.abs(from.x - segment.from.x);
	if (offset >= gap) return false;
	const [low, high] = horizontal
		? [Math.min(from.x, to.x), Math.max(from.x, to.x)]
		: [Math.min(from.y, to.y), Math.max(from.y, to.y)];
	const [otherLow, otherHigh] = horizontal
		? [Math.min(segment.from.x, segment.to.x), Math.max(segment.from.x, segment.to.x)]
		: [Math.min(segment.from.y, segment.to.y), Math.max(segment.from.y, segment.to.y)];
	return Math.min(high, otherHigh) - Math.max(low, otherLow) > 0;
}
