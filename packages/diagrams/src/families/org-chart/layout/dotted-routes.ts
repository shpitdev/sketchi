import {
	balancedWrapToWidth,
	canvasFrameNameBox,
	estimateTextWidth,
	GROUP_OUTLINE_CLEARANCE,
	wrappedLabelWidth,
} from "@sketchi/drawing";
import {
	ROUTE_BUDGET,
	routeOrthogonal,
	routeSegments,
} from "../../orthogonal-routes/route-orthogonal";
import type {
	RouteObstacle,
	RoutePoint,
	RoutePort,
	RouteSegment,
} from "../../orthogonal-routes/route-types";
import type { OrgChartDiagram } from "../document";
import { ORG_LINE_HEIGHT, textLineCount } from "./cards";
import { type OrgPoint, type OrgRect, simplifyPolyline } from "./tree";

const DOTTED_LABEL_FONT_SIZE = 13;
/** Dotted lines keep this far from cards they do not join, and from region frames. */
const CARD_CLEARANCE = 6;
/** What a dotted line pays to cross a reporting line, in units of route length. */
const HIERARCHY_CROSSING_COST = 500;
/** The clearance a line keeps when no search finds one at CARD_CLEARANCE. */
const RELAXED_CLEARANCE = 3;
const FRAME_CLEARANCE = 8;
/** Horizontal runs of dotted lines prefer these offsets from card edges. */
const LANE_OFFSETS = [14, 22, 30];
const DENSE_LANE_OFFSETS = [8, 18, 26, 36];
/** Search steps dotted lines may spend, per line and in all. */
const DOTTED_BUDGET_PER_LINE = 48_000;
const DOTTED_BUDGET = 400_000;

type OrgDottedLine = OrgChartDiagram["dottedLines"][number];

export interface PlacedFrame extends OrgRect {
	readonly id: string;
	readonly name: string;
}

export interface PlacedLink {
	readonly manager: string;
	readonly report: string;
	readonly points: readonly OrgPoint[];
	readonly frameId: string | undefined;
}

interface DottedLabel {
	readonly x: number;
	readonly y: number;
	readonly text: string;
	readonly fontSize: number;
	readonly lineHeight: number;
	readonly maxWidth: number;
}

export interface DottedRoute {
	readonly line: OrgDottedLine;
	readonly points: readonly OrgPoint[];
	readonly label: DottedLabel | undefined;
}

export interface DottedRoutes {
	readonly routes: readonly DottedRoute[];
	readonly unrouted: number;
}

interface PlacedChart {
	readonly rects: ReadonlyMap<string, OrgRect>;
	readonly frames: readonly PlacedFrame[];
	readonly frameOf: ReadonlyMap<string, string>;
	readonly links: readonly PlacedLink[];
}

interface TextRect {
	readonly left: number;
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
}

interface LabelSpot {
	readonly text: string;
	readonly width: number;
	readonly rect: TextRect;
	readonly covers: boolean;
}

interface DottedRouting {
	readonly chart: PlacedChart;
	readonly lineCount: number;
	readonly detours: boolean;
	readonly cards: readonly OrgRect[];
	readonly names: readonly OrgRect[];
	readonly outlines: readonly RouteSegment[];
	readonly gaps: readonly number[];
	readonly around: readonly number[];
	readonly lanes: readonly number[];
	readonly denseLanes: readonly number[];
	readonly highest: number;
	readonly top: number;
	readonly bottom: number;
	readonly reach: { readonly left: number; readonly right: number };
	readonly taken: Map<string, OrgPoint[]>;
	readonly routed: RouteSegment[];
	readonly budget: { remaining: number };
	readonly placedLabels: TextRect[];
	/** Lines that went over the chart, each on a lane of its own. */
	overs: number;
	unrouted: number;
}

interface DottedEnds {
	readonly line: OrgDottedLine;
	readonly from: OrgRect;
	readonly to: OrgRect;
	readonly endFrames: ReadonlySet<string | undefined>;
	readonly inside: string | undefined;
	readonly sources: readonly RoutePort[];
	readonly targets: readonly RoutePort[];
	readonly near: readonly number[];
	readonly linesLeft: number;
}

interface SearchGrid {
	readonly lanes: readonly number[];
	readonly denseLanes: readonly number[];
}

const toRouteBox = (rect: OrgRect, grow = 0) => ({
	left: rect.x - grow,
	top: rect.y - grow,
	right: rect.x + rect.width + grow,
	bottom: rect.y + rect.height + grow,
});

/**
 * Route every dotted-line report clear of the cards it does not join, the
 * regions neither end sits in and every region name, never along a solid line
 * or an earlier dotted one, and with `detours`, around the hierarchy rather than
 * across it where it can; each label beside its line and never over a card.
 */
export function routeDottedLines(
	lines: readonly OrgDottedLine[],
	chart: PlacedChart,
	detours: boolean,
): DottedRoutes {
	if (lines.length === 0) return { routes: [], unrouted: 0 };
	const routing = dottedRouting(chart, lines.length, detours);
	const routes = lines.map((line, index) => routeDottedLine(routing, line, index));
	return { routes, unrouted: routing.unrouted };
}

function dottedRouting(chart: PlacedChart, lineCount: number, detours: boolean): DottedRouting {
	const { rects, frames, links } = chart;
	const taken = new Map<string, OrgPoint[]>();
	for (const link of links) {
		const first = link.points[0]!;
		const last = link.points.at(-1)!;
		taken.set(link.manager, [...(taken.get(link.manager) ?? []), first]);
		taken.set(link.report, [...(taken.get(link.report) ?? []), last]);
	}
	const routed: RouteSegment[] = links.flatMap((link) => routeSegments(link.points));
	const edgesY = [...rects.values()].flatMap((rect) => [rect.y, rect.y + rect.height]);
	const lanesFor = (offsets: readonly number[]) =>
		[...rects.values()].flatMap((rect) =>
			offsets.flatMap((offset) => [rect.y - offset, rect.y + rect.height + offset]),
		);
	// The middle of every gap between a card and the next one below it, as in a stack.
	const cards = [...rects.values()];
	const gaps = cards.flatMap((upper) => {
		const below = cards
			.filter(
				(lower) =>
					lower.y >= upper.y + upper.height &&
					lower.x < upper.x + upper.width &&
					upper.x < lower.x + lower.width,
			)
			.map((lower) => lower.y);
		return below.length === 0 ? [] : [(upper.y + upper.height + Math.min(...below)) / 2];
	});
	const names = frames.map((frame) => canvasFrameNameBox(frame));
	// Above each region's name and below each region, and around the whole chart, so a
	// line can always go around what it cannot pass.
	const highest = Math.min(...edgesY, ...names.map((name) => name.y));
	const lowest = Math.max(...edgesY, ...frames.map((frame) => frame.y + frame.height));
	const around = [
		...names.map((name) => name.y - 10),
		...frames.flatMap((frame) => [frame.y + frame.height + 14, frame.y + frame.height + 24]),
		highest - 24,
		lowest + 24,
	];
	return {
		chart,
		lineCount,
		detours,
		cards,
		names,
		outlines: frames.flatMap((frame) =>
			routeSegments([
				{ x: frame.x, y: frame.y },
				{ x: frame.x + frame.width, y: frame.y },
				{ x: frame.x + frame.width, y: frame.y + frame.height },
				{ x: frame.x, y: frame.y + frame.height },
				{ x: frame.x, y: frame.y },
			]),
		),
		gaps,
		around,
		lanes: [...lanesFor(LANE_OFFSETS), ...gaps, ...around],
		denseLanes: [...lanesFor([...LANE_OFFSETS, ...DENSE_LANE_OFFSETS]), ...gaps, ...around],
		highest,
		top: highest - 60 - 10 * lineCount,
		bottom: lowest + 60,
		reach: {
			left: Math.min(...cards.map((rect) => rect.x), ...frames.map((frame) => frame.x)) - 60,
			right:
				Math.max(
					...cards.map((rect) => rect.x + rect.width),
					...frames.map((frame) => frame.x + frame.width),
				) + 60,
		},
		taken,
		routed,
		budget: { remaining: Math.min(DOTTED_BUDGET, lineCount * DOTTED_BUDGET_PER_LINE) },
		placedLabels: [],
		overs: 0,
		unrouted: 0,
	};
}

function routeDottedLine(routing: DottedRouting, line: OrgDottedLine, index: number): DottedRoute {
	const ends = dottedEnds(routing, line, index);
	const through = routeThrough(routing, ends);
	const detour = detourAround(routing, ends, through);
	const searched =
		detour && through && routeCost(detour, routing.routed) < routeCost(through, routing.routed)
			? detour
			: through;
	const overRoute = searched ? undefined : routeOverChart(routing, ends);
	if (overRoute) routing.overs += 1;
	if (!searched && !overRoute) routing.unrouted += 1;
	let points = simplifyPolyline(searched ?? overRoute ?? straightRoute(ends.from, ends.to)).map(
		({ x, y }) => ({ x, y }),
	);
	const label = line.label?.trim();
	let spot = label === undefined ? undefined : labelSpot(routing, label, points);
	// A label never covers a card. Where no spot beside the route is clear of every card
	// and region name, the line goes over the chart instead, whose top run always has room.
	if (
		label !== undefined &&
		spot?.covers &&
		!overRoute &&
		routing.budget.remaining >= ROUTE_BUDGET + ends.linesLeft * DOTTED_BUDGET_PER_LINE
	) {
		const overInstead = routeOverChart(routing, ends);
		const overSpot = overInstead && labelSpot(routing, label, overInstead);
		if (overInstead && overSpot && !overSpot.covers) {
			routing.overs += 1;
			points = overInstead.map(({ x, y }) => ({ x, y }));
			spot = overSpot;
		}
	}
	// Past that, it sits above the whole chart, over where its line starts.
	if (spot?.covers) spot = labelAboveChart(routing, spot, points[0]!.x, points);
	routing.routed.push(...routeSegments(points));
	const { taken } = routing;
	taken.set(line.report, [...(taken.get(line.report) ?? []), points[0]!]);
	taken.set(line.manager, [...(taken.get(line.manager) ?? []), points.at(-1)!]);
	if (spot !== undefined) routing.placedLabels.push(spot.rect);
	return {
		line,
		points,
		label:
			spot === undefined
				? undefined
				: {
						x: (spot.rect.left + spot.rect.right) / 2,
						y: (spot.rect.top + spot.rect.bottom) / 2,
						text: spot.text,
						fontSize: DOTTED_LABEL_FONT_SIZE,
						lineHeight: ORG_LINE_HEIGHT,
						maxWidth: spot.width,
					},
	};
}

function dottedEnds(routing: DottedRouting, line: OrgDottedLine, index: number): DottedEnds {
	const { rects, frameOf } = routing.chart;
	const from = rects.get(line.report)!;
	const to = rects.get(line.manager)!;
	return {
		line,
		from,
		to,
		endFrames: new Set([frameOf.get(line.report), frameOf.get(line.manager)]),
		inside:
			frameOf.get(line.report) === frameOf.get(line.manager) ? frameOf.get(line.report) : undefined,
		sources: cardPorts(from, routing.taken.get(line.report) ?? [], false),
		targets: cardPorts(to, routing.taken.get(line.manager) ?? [], true),
		near: [
			...routing.around,
			...routing.lanes.filter((y) =>
				[from, to].some((rect) => y > rect.y - 120 && y < rect.y + rect.height + 120),
			),
		],
		linesLeft: routing.lineCount - 1 - index,
	};
}

function dottedObstacles(
	routing: DottedRouting,
	ends: DottedEnds,
	clearance: number,
	outlines: boolean,
): RouteObstacle[] {
	const { rects, frames } = routing.chart;
	const { line, endFrames, inside } = ends;
	// Cards and unrelated regions, then region outlines a line may cross but never run
	// along, and keep a line between two people of one region inside it. Only a line
	// no search finds under those keeps closer to cards and may follow an outline.
	return [
		...[...rects].map(([id, rect]) => ({
			box: toRouteBox(rect),
			clearance,
			...(id === line.report || id === line.manager ? { own: true } : {}),
		})),
		...routing.names.map((name) => ({
			box: toRouteBox(name),
			clearance: 2,
		})),
		...frames
			.filter((frame) => !endFrames.has(frame.id))
			.map((frame) => ({
				box: toRouteBox(frame),
				clearance: Math.min(clearance, FRAME_CLEARANCE),
			})),
		...frames
			.filter((frame) => outlines || inside === frame.id)
			.flatMap((frame) =>
				[
					{ ...frame, height: 0 },
					{ ...frame, y: frame.y + frame.height, height: 0 },
					{ ...frame, width: 0 },
					{ ...frame, x: frame.x + frame.width, width: 0 },
				].map((edge) => ({
					box: toRouteBox(edge),
					clearance: GROUP_OUTLINE_CLEARANCE,
					...(inside === frame.id ? {} : { parallel: true }),
				})),
			),
	];
}

function searchDotted(
	routing: DottedRouting,
	obstacles: RouteObstacle[],
	grids: readonly SearchGrid[],
	ports: { sources: readonly RoutePort[]; targets: readonly RoutePort[] },
	goAround: boolean,
): RoutePoint[] | undefined {
	const { budget, routed } = routing;
	return grids
		.flatMap((grid) => {
			const own = { remaining: Math.min(budget.remaining, ROUTE_BUDGET) };
			const found = routeOrthogonal({
				...ports,
				obstacles,
				...grid,
				routed,
				top: routing.top,
				bottom: routing.bottom,
				reach: routing.reach,
				// The way around searches the whole chart and pays a reporting line's crossing in full,
				// whichever way it heads.
				...(goAround
					? { wide: true, crossingCost: HIERARCHY_CROSSING_COST, backCrossingFactor: 1 }
					: {}),
				budget: own,
			});
			budget.remaining -= Math.min(budget.remaining, ROUTE_BUDGET) - own.remaining;
			return found ? [simplifyPolyline(found)] : [];
		})
		.reduce<RoutePoint[] | undefined>(
			(best, route) => (!best || routeCost(route, routed) < routeCost(best, routed) ? route : best),
			undefined,
		);
}

function routeThrough(routing: DottedRouting, ends: DottedEnds): RoutePoint[] | undefined {
	const { gaps, around, lanes, denseLanes } = routing;
	const ports = { sources: ends.sources, targets: ends.targets };
	// The search keeps to the lanes it is given, so it runs through the open channels
	// alone and through every lane, and the plainer route wins.
	return (
		searchDotted(
			routing,
			dottedObstacles(routing, ends, CARD_CLEARANCE, true),
			[
				{ lanes: [...gaps, ...around], denseLanes: lanes },
				{ lanes, denseLanes },
			],
			ports,
			false,
		) ??
		// A line across the whole chart searches a sparser grid: the lanes near its ends,
		// and those around the regions and the chart.
		searchDotted(
			routing,
			dottedObstacles(routing, ends, CARD_CLEARANCE, true),
			[{ lanes: ends.near, denseLanes: ends.near }],
			ports,
			false,
		) ??
		searchDotted(
			routing,
			dottedObstacles(routing, ends, RELAXED_CLEARANCE, false),
			[{ lanes: denseLanes, denseLanes }],
			ports,
			false,
		)
	);
}

function detourAround(
	routing: DottedRouting,
	ends: DottedEnds,
	through: RoutePoint[] | undefined,
): RoutePoint[] | undefined {
	// The searches near its ends find the way through; when that crosses the hierarchy, one
	// over the whole chart looks for a way around, while the lines still to route keep their
	// share of the budget.
	return routing.detours &&
		through &&
		routeCrossings(through, routing.routed) > 0 &&
		routing.budget.remaining >= ROUTE_BUDGET + ends.linesLeft * DOTTED_BUDGET_PER_LINE
		? searchDotted(
				routing,
				dottedObstacles(routing, ends, CARD_CLEARANCE, true),
				[{ lanes: [...routing.gaps, ...routing.around], denseLanes: routing.lanes }],
				{ sources: ends.sources, targets: ends.targets },
				true,
			)
		: undefined;
}

function routeOverChart(routing: DottedRouting, ends: DottedEnds): RoutePoint[] | undefined {
	// Past every search, a line across the chart goes over it: up out of the report's
	// subtree to a lane above everything, along it, and down into the manager's.
	// Its run along the lane joins two searches unchecked, so the lane lies above every line.
	const y = Math.min(
		routing.highest - 24 - 10 * routing.overs,
		...routing.routed.flatMap((run) => [run.from.y - 10, run.to.y - 10]),
	);
	const columns = (rect: OrgRect, direction: 1 | 3): RoutePort[] =>
		[0, -1, 1, -2, 2, -4, 4].map((step) => ({
			x: rect.x + rect.width / 2 + step * 48,
			y,
			direction,
			cost: Math.abs(step) * 8,
		}));
	const grid = [{ lanes: [...ends.near, y], denseLanes: [...ends.near, y] }];
	const up = searchDotted(
		routing,
		dottedObstacles(routing, ends, CARD_CLEARANCE, true),
		grid,
		{ sources: ends.sources, targets: columns(ends.from, 3) },
		false,
	);
	const down =
		up &&
		searchDotted(
			routing,
			dottedObstacles(routing, ends, CARD_CLEARANCE, true),
			grid,
			{ sources: columns(ends.to, 1), targets: ends.targets },
			false,
		);
	return up && down ? simplifyPolyline([...up, ...down]) : undefined;
}

/**
 * Where a dotted line may leave or reach a card: the middle of either side
 * and a quarter in from either end of its top and bottom, skipping any point a
 * solid line already uses.
 */
function cardPorts(rect: OrgRect, taken: readonly OrgPoint[], entering: boolean): RoutePort[] {
	const { x, y, width, height } = rect;
	const candidates: { x: number; y: number; outward: 0 | 1 | 2 | 3; cost: number }[] = [
		{ x: x + width, y: y + height / 2, outward: 0, cost: 0 },
		{ x, y: y + height / 2, outward: 2, cost: 0 },
		{ x: x + width, y: y + height / 4, outward: 0, cost: 4 },
		{ x, y: y + height / 4, outward: 2, cost: 4 },
		{ x: x + (3 * width) / 4, y: y + height, outward: 1, cost: 6 },
		{ x: x + width / 4, y: y + height, outward: 1, cost: 6 },
		{ x: x + (3 * width) / 4, y, outward: 3, cost: 6 },
		{ x: x + width / 4, y, outward: 3, cost: 6 },
	];
	return candidates
		.filter(
			(port) =>
				!taken.some((point) => Math.abs(point.x - port.x) + Math.abs(point.y - port.y) < 14),
		)
		.map((port) => ({
			x: port.x,
			y: port.y,
			// A route enters its target traveling inward, against the side's outward direction.
			direction: (entering ? (port.outward + 2) % 4 : port.outward) as 0 | 1 | 2 | 3,
			cost: port.cost,
		}));
}

/** How many times a route crosses the lines drawn before it. */
function routeCrossings(points: readonly RoutePoint[], routed: readonly RouteSegment[]): number {
	let crossings = 0;
	for (const run of routeSegments(points)) {
		const horizontal = Math.abs(run.to.y - run.from.y) < 0.01;
		for (const other of routed) {
			const otherHorizontal = Math.abs(other.to.y - other.from.y) < 0.01;
			if (horizontal === otherHorizontal) continue;
			const [across, along] = horizontal ? [run, other] : [other, run];
			const x = along.from.x;
			const y = across.from.y;
			if (
				x > Math.min(across.from.x, across.to.x) + 0.5 &&
				x < Math.max(across.from.x, across.to.x) - 0.5 &&
				y > Math.min(along.from.y, along.to.y) + 0.5 &&
				y < Math.max(along.from.y, along.to.y) - 0.5
			)
				crossings += 1;
		}
	}
	return crossings;
}

/** What a reader pays to follow a route: its length, a bend's worth per turn and more per crossing. */
function routeCost(points: readonly RoutePoint[], routed: readonly RouteSegment[]): number {
	const runs = routeSegments(points);
	return (
		24 * Math.max(0, runs.length - 1) +
		runs.reduce(
			(length, run) => length + Math.abs(run.to.x - run.from.x) + Math.abs(run.to.y - run.from.y),
			0,
		) +
		HIERARCHY_CROSSING_COST * routeCrossings(points, routed)
	);
}

/**
 * A last resort when no search finds a clear route: one straight dashed line
 * from the report's outline to the manager's, drawn under the cards it passes.
 */
function straightRoute(from: OrgRect, to: OrgRect): RoutePoint[] {
	const center = (rect: OrgRect) => ({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
	const [a, b] = [center(from), center(to)];
	// Where the line between the centers leaves a card: its nearest crossing of the outline.
	const exit = (rect: OrgRect, toward: RoutePoint, away: RoutePoint) => {
		const dx = toward.x - away.x;
		const dy = toward.y - away.y;
		const scale = Math.min(
			dx === 0 ? Infinity : rect.width / 2 / Math.abs(dx),
			dy === 0 ? Infinity : rect.height / 2 / Math.abs(dy),
		);
		return { x: away.x + dx * scale, y: away.y + dy * scale };
	};
	return [exit(from, b, a), exit(to, a, b)];
}

const rectsMeet = (a: TextRect, b: TextRect, gap: number) =>
	a.left < b.right + gap &&
	b.left < a.right + gap &&
	a.top < b.bottom + gap &&
	b.top < a.bottom + gap;

/** Whether a run passes within `gap` of a box. */
function runMeets(from: RoutePoint, to: RoutePoint, box: TextRect, gap: number): boolean {
	return rectsMeet(
		{
			left: Math.min(from.x, to.x),
			right: Math.max(from.x, to.x),
			top: Math.min(from.y, to.y),
			bottom: Math.max(from.y, to.y),
		},
		box,
		gap,
	);
}

/**
 * Where a label sits beside its route: by the longest run it fits beside, clear of cards,
 * lines, regions and other labels, on one line or balanced onto two or three to fit.
 */
function labelSpot(
	routing: DottedRouting,
	label: string,
	points: readonly RoutePoint[],
): LabelSpot {
	const { cards, names, outlines, placedLabels, routed } = routing;
	const runs = routeSegments(points).toSorted(
		(a, b) =>
			Math.abs(b.to.x - b.from.x) +
			Math.abs(b.to.y - b.from.y) -
			(Math.abs(a.to.x - a.from.x) + Math.abs(a.to.y - a.from.y)),
	);
	const allRuns = [...routed, ...routeSegments(points)];
	// Covering a card or a name reads worst, crossing a line least.
	const collisions = (rect: TextRect) =>
		100 * cards.filter((card) => rectsMeet(rect, toRouteBox(card), 4)).length +
		100 * names.filter((name) => rectsMeet(rect, toRouteBox(name), 2)).length +
		10 * outlines.filter((run) => runMeets(run.from, run.to, rect, 3)).length +
		10 * placedLabels.filter((other) => rectsMeet(rect, other, 4)).length +
		allRuns.filter((run) => runMeets(run.from, run.to, rect, 3)).length;
	const singleWidth = estimateTextWidth(label, DOTTED_LABEL_FONT_SIZE);
	const forms = [1, 2, 3].map((lines) => {
		const text =
			lines === 1
				? label
				: balancedWrapToWidth(
						label,
						Math.ceil(singleWidth / lines) + DOTTED_LABEL_FONT_SIZE,
						DOTTED_LABEL_FONT_SIZE,
					);
		// Measured as the region check reads free text: its wrapped box at 1.35 lines.
		const width = wrappedLabelWidth(
			text,
			DOTTED_LABEL_FONT_SIZE,
			Math.ceil(estimateTextWidth(text, DOTTED_LABEL_FONT_SIZE)),
		);
		return { text, width, height: Math.ceil(textLineCount(text) * DOTTED_LABEL_FONT_SIZE * 1.35) };
	});
	// Along each run, nearest its middle first, on either side.
	const candidates = forms.flatMap(({ text, width, height }, form) =>
		runs.flatMap((run) => {
			const horizontal = Math.abs(run.to.y - run.from.y) < 0.01;
			return [0.5, 0.3, 0.7, 0.15, 0.85].flatMap((share) => {
				const at = {
					x: run.from.x + (run.to.x - run.from.x) * share,
					y: run.from.y + (run.to.y - run.from.y) * share,
				};
				return [6, 14, 30, 50, 80].flatMap((offset) =>
					(horizontal
						? [-1, 1].map((side) => ({
								left: at.x - width / 2,
								right: at.x + width / 2,
								top: side < 0 ? at.y - offset - height : at.y + offset,
								bottom: side < 0 ? at.y - offset : at.y + offset + height,
							}))
						: [1, -1].map((side) => ({
								left: side > 0 ? at.x + offset : at.x - offset - width,
								right: side > 0 ? at.x + offset + width : at.x - offset,
								top: at.y - height / 2,
								bottom: at.y + height / 2,
							}))
					).map((rect) => ({ text, width, rect, offset, form, score: collisions(rect) })),
				);
			});
		}),
	);
	// The spot touching the fewest cards, lines and labels; of those, the nearest its line,
	// then on the fewest lines.
	const spot = candidates.reduce((best, candidate) =>
		candidate.score < best.score ||
		(candidate.score === best.score &&
			(candidate.offset < best.offset ||
				(candidate.offset === best.offset && candidate.form < best.form)))
			? candidate
			: best,
	);
	return {
		text: spot.text,
		width: spot.width,
		rect: spot.rect,
		covers:
			cards.some((card) => rectsMeet(spot.rect, toRouteBox(card), 0)) ||
			names.some((name) => rectsMeet(spot.rect, toRouteBox(name), 0)),
	};
}

/** A label's spot above everything drawn so far, centered on `x`. */
function labelAboveChart(
	routing: DottedRouting,
	spot: LabelSpot,
	x: number,
	points: readonly RoutePoint[],
): LabelSpot {
	const bottom =
		Math.min(
			routing.highest,
			...routing.placedLabels.map((rect) => rect.top),
			...[...routing.routed, ...routeSegments(points)].flatMap((run) => [run.from.y, run.to.y]),
		) - 8;
	const height = spot.rect.bottom - spot.rect.top;
	return {
		...spot,
		rect: { left: x - spot.width / 2, right: x + spot.width / 2, top: bottom - height, bottom },
		covers: false,
	};
}
