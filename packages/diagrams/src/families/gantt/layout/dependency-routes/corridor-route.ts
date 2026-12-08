import { ROUTE_APPROACH } from "../../../orthogonal-routes/search-grid";
import { routeHead } from "../../../orthogonal-routes/route-orthogonal";
import type {
	RouteObstacle,
	RoutePoint,
	RouteSegment,
} from "../../../orthogonal-routes/route-types";
import type { Box, Row } from "../chart-plan";
import { CONFLICT_MARGIN, segmentEnters } from "./route-conflicts";

/** A corridor between the date column and the axis start, free for dependencies. */
export const CORRIDOR_WIDTH = 24;
/** Routes keep this far above and below bars, and farther beside them. */
export const BAR_CLEARANCE = 4;
export const BAR_SIDE_CLEARANCE = 8;

/** Corridor routes try offsets this far apart, nearest the preferred one first. */
const CORRIDOR_STEP = 1;
/** The corridor's first column, clear of the date column's edge. */
const CORRIDOR_LEFT = 1.5;
/** Gaps a corridor route keeps from earlier routes, widest first; it settles for the widest it can keep. */
const CORRIDOR_GAPS = [2.5, 2, 0.3, 0.05, 0];
/** Exits along a short predecessor are tried this close together. */
const CORRIDOR_FINE_STEP = 0.5;
/** Exits are tried this far either side of a bar's preferred exit. */
const CORRIDOR_EXIT_REACH = 12;

/** Offsets around `center` within `reach`, `step` apart, nearest first. */
function nearest(center: number, reach: number, step = CORRIDOR_STEP): number[] {
	const steps = Math.max(0, Math.floor(reach / step));
	return [
		center,
		...Array.from({ length: steps }, (_, index) => (index + 1) * step).flatMap((offset) => [
			center + offset,
			center - offset,
		]),
	];
}

interface CorridorEnds {
	/** Marks its gutter run keeps above or below: every mark but its own, laid out clear. */
	readonly marks: readonly Box[];
	readonly source: Box;
	readonly sourceMilestone: boolean;
	readonly sourceRow: Row;
	readonly target: Box;
	readonly targetMilestone: boolean;
	readonly rowsTop: number;
	readonly rowsBottom: number;
	readonly routed: readonly RouteSegment[];
	readonly heads: readonly RouteObstacle[];
	readonly taken: readonly RoutePoint[];
	/** First runs of the routes leaving this one's predecessor, which its own first run may lie beside. */
	readonly siblings: ReadonlySet<RouteSegment>;
}

/** A run, and whether it is the route's first, which may lie beside its siblings'. */
type CorridorRun = readonly [RoutePoint, RoutePoint, boolean?];

interface CorridorSearch {
	readonly ends: CorridorEnds;
	readonly heads: readonly Box[];
	readonly level: readonly RouteSegment[];
	readonly upright: readonly RouteSegment[];
}

const CORRIDOR_MIDDLE = CORRIDOR_WIDTH / 2;

/**
 * The last resort when the search finds no route within its budget: down from the
 * predecessor's end into the gutter below its row, left to the corridor before the
 * axis, along it to the successor's row, and right into the successor's start.
 * Gutters, the corridor and a row's stretch before its task hold no bars or text; the
 * route keeps as clear of the bars and diamonds beside them as a searched route does.
 * Each run takes the nearest offset that keeps clear of earlier routes and
 * arrowheads, or failing that the nearest that at least never lies on a route.
 */
export function corridorRoute(ends: CorridorEnds): RoutePoint[] {
	const search: CorridorSearch = {
		ends,
		heads: ends.heads.map(({ box }) => box),
		level: ends.routed.filter((segment) => Math.abs(segment.from.y - segment.to.y) < 0.01),
		upright: ends.routed.filter((segment) => Math.abs(segment.from.y - segment.to.y) >= 0.01),
	};
	const [exit, gutters] = chooseCorridor(search, corridorExits(ends), ([point, gutters]) => [
		[point, { x: point.x, y: gutters[0]! }, true],
		[
			{ x: point.x, y: gutters[0]! },
			{ x: CORRIDOR_MIDDLE, y: gutters[0]! },
		],
	]);
	const gutter = chooseCorridor(search, gutters, (y) => [
		[exit, { x: exit.x, y }, true],
		[
			{ x: exit.x, y },
			{ x: CORRIDOR_MIDDLE, y },
		],
	]);
	const entry = corridorEntry(search);
	// Half-pixel columns first; tenths only when a crowded corridor leaves nothing else.
	const reach = CORRIDOR_MIDDLE - CORRIDOR_LEFT;
	const corridor = chooseCorridor(
		search,
		[
			...nearest(CORRIDOR_MIDDLE, reach, CORRIDOR_FINE_STEP),
			...nearest(CORRIDOR_MIDDLE + 0.1, reach - 0.1, 0.1),
		],
		(x) => [
			[
				{ x: exit.x, y: gutter },
				{ x, y: gutter },
			],
			[
				{ x, y: gutter },
				{ x, y: entry.y },
			],
			[{ x, y: entry.y }, entry],
		],
	);
	return [
		exit,
		{ x: exit.x, y: gutter },
		{ x: corridor, y: gutter },
		{ x: corridor, y: entry.y },
		entry,
	];
}

/**
 * How closely a run comes to earlier routes: 0 keeps every gap and arrowhead clear; through an
 * arrowhead is as bad as nearly touching a route; 4 lies on one.
 */
function corridorTier(
	{ ends, heads, level, upright }: CorridorSearch,
	[from, to, leaving]: CorridorRun,
): number {
	const horizontal = Math.abs(from.y - to.y) < 0.01;
	const at = horizontal ? from.y : from.x;
	const low = horizontal ? Math.min(from.x, to.x) : Math.min(from.y, to.y);
	const high = horizontal ? Math.max(from.x, to.x) : Math.max(from.y, to.y);
	let gap = Infinity;
	for (const segment of horizontal ? level : upright) {
		// A route may leave beside the others leaving its predecessor, on its first run only.
		if (leaving && ends.siblings.has(segment)) continue;
		const offset = Math.abs((horizontal ? segment.from.y : segment.from.x) - at);
		if (offset >= gap) continue;
		const otherLow = horizontal
			? Math.min(segment.from.x, segment.to.x)
			: Math.min(segment.from.y, segment.to.y);
		const otherHigh = horizontal
			? Math.max(segment.from.x, segment.to.x)
			: Math.max(segment.from.y, segment.to.y);
		if (Math.min(high, otherHigh) - Math.max(low, otherLow) > 0) gap = offset;
	}
	const tier = CORRIDOR_GAPS.findIndex((distance) => gap >= distance);
	return heads.some((box) => segmentEnters({ from, to }, box)) ? Math.max(tier, 3) : tier;
}

/** The candidate whose closest run keeps the widest gap, then whose runs keep wider gaps overall. */
function chooseCorridor<T>(
	search: CorridorSearch,
	candidates: readonly T[],
	runs: (candidate: T) => CorridorRun[],
	extra: (candidate: T) => boolean = () => true,
): T {
	let best: { candidate: T; score: number } | undefined;
	for (const candidate of candidates) {
		const tiers = runs(candidate).map((run) => corridorTier(search, run));
		const score =
			Math.max(...tiers, extra(candidate) ? 0 : 1) * 100 +
			tiers.reduce((sum, tier) => sum + tier, 0);
		if (!best || score < best.score) best = { candidate, score };
		if (score === 0) break;
	}
	return best!.candidate;
}

function corridorExits(ends: CorridorEnds): (readonly [RoutePoint, number[]])[] {
	const { source } = ends;
	const sourceCenter = (source.left + source.right) / 2;
	const halfWidth = (source.right - source.left) / 2;
	// A bar is left near its end, through its bottom or else its top; a milestone through the
	// vertices there or the edges beside them.
	const along = (side: 1 | -1) =>
		ends.sourceMilestone
			? nearest(sourceCenter, halfWidth - 4, CORRIDOR_FINE_STEP).map((x) => ({
					x,
					y: (side === 1 ? source.bottom : source.top) - side * Math.abs(x - sourceCenter),
				}))
			: nearest(
					Math.max(sourceCenter, source.right - 6),
					Math.min(2 * halfWidth, CORRIDOR_EXIT_REACH),
					CORRIDOR_FINE_STEP,
				)
					.filter((x) => x >= source.left + 0.5 && x <= source.right - 0.5)
					.map((x) => ({ x, y: side === 1 ? source.bottom : source.top }));
	// Whole-pixel gutter heights first; half and tenth pixels only when a crowded gutter leaves
	// nothing else.
	const heights = (at: number) => [
		...nearest(at, 8),
		...nearest(at, 8, CORRIDOR_FINE_STEP),
		...nearest(at + 0.1, 8, 0.1),
	];
	// A gutter run from the exit to the corridor keeps above or below every mark it passes.
	const clearOfMarks = (y: number, exitX: number) =>
		ends.marks.every(
			(box) =>
				box.right <= CORRIDOR_LEFT ||
				box.left >= exitX ||
				y <= box.top - BAR_CLEARANCE ||
				y >= box.bottom + BAR_CLEARANCE,
		);
	const below = heights(ends.sourceRow.top + ends.sourceRow.height).filter(
		(y) => y >= source.bottom + 2 && y <= ends.rowsBottom - 1,
	);
	const above = heights(ends.sourceRow.top).filter(
		(y) => y <= source.top - 2 && y >= ends.rowsTop + 1,
	);
	// The exit first, judged along its gutter's middle to the corridor; then the gutter height
	// that suits it.
	const exitsBy = (clear: boolean) =>
		[
			...along(1).map(
				(point) => [point, below.filter((y) => !clear || clearOfMarks(y, point.x))] as const,
			),
			...along(-1).map(
				(point) => [point, above.filter((y) => !clear || clearOfMarks(y, point.x))] as const,
			),
		].filter(([, gutters]) => gutters.length > 0);
	// Gutter heights clear of the marks beside them where any exit has one; else any height.
	const clearExits = exitsBy(true);
	return clearExits.length > 0 ? clearExits : exitsBy(false);
}

function corridorEntry(search: CorridorSearch): RoutePoint {
	const { target, targetMilestone, taken, routed } = search.ends;
	const middle = (target.top + target.bottom) / 2;
	const half = (target.bottom - target.top) / 2;
	const aspect = (target.right - target.left) / (target.bottom - target.top);
	// A bar is entered through its left side; a milestone through its left vertex or the edges beside it.
	const entries = nearest(middle, half - (targetMilestone ? 4 : 3)).map((y) => ({
		x: targetMilestone ? target.left + Math.abs(y - middle) * aspect : target.left,
		y,
	}));
	// The entry first, judged from the corridor's middle; then the column that suits both ends.
	return chooseCorridor(
		search,
		entries,
		(point) => [[{ x: CORRIDOR_MIDDLE, y: point.y }, point]],
		(point) => {
			const head = routeHead(
				[{ x: point.x - ROUTE_APPROACH, y: point.y }, point],
				ROUTE_APPROACH,
				CONFLICT_MARGIN,
			);
			return (
				taken.every((other) => Math.hypot(other.x - point.x, other.y - point.y) >= 3) &&
				!routed.some((segment) => segmentEnters(segment, head))
			);
		},
	);
}
