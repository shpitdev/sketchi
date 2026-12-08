import { sourceTop, targetTop, type SankeyPlan } from "./arrange";
import {
	round,
	type DrawnBand,
	type SankeyLayoutBand,
	type SankeyLayoutNode,
} from "./bars-and-bands";
import { curvePoint, curveYAt, polygonBounds, type Point, type SankeyBox } from "./geometry";
import { type SankeyText } from "./label-text";
import { type SankeyGraph, type Segment } from "./sankey-graph";
import { SANKEY_LABEL_GAP, SANKEY_NODE_WIDTH, SANKEY_VALUE_FONT } from "./sankey-metrics";

/**
 * A value along a band's curve, or on a leader, keeps at least this far from every
 * other band, so it never reads as sitting on one.
 */
const MID_CLEARANCE = 5;
/** The last-resort search for a value's spot tries at most about this many places. */
const GRID_SPOTS = 2_500;
/** How far a crowded value may move from its band, in steps, on a leader. */
const LEADER_RADII = [26, 40, 56, 76, 100, 130, 170, 220, 300] as const;

/** What a flow value must keep clear of: labels and values placed so far, leaders, bars and bands. */
interface ValueRoom {
	readonly placed: SankeyBox[];
	readonly bars: readonly SankeyBox[];
	readonly outlines: readonly { readonly band: DrawnBand; readonly bounds: SankeyBox }[];
	readonly leaders: (readonly [Point, Point])[];
}

interface LeaderSpot {
	readonly text: SankeyText;
	readonly leader: readonly [Point, Point];
}

export function sankeyBoxesOverlap(a: SankeyBox, b: SankeyBox, gap = 0): boolean {
	return (
		a.left < b.right + gap &&
		b.left < a.right + gap &&
		a.top < b.bottom + gap &&
		b.top < a.bottom + gap
	);
}

/** Whether a segment passes through a box's interior. */
export function segmentMeetsBox(from: Point, to: Point, box: SankeyBox): boolean {
	let low = 0;
	let high = 1;
	const dx = to.x - from.x;
	const dy = to.y - from.y;
	for (const [p, q] of [
		[-dx, from.x - box.left],
		[dx, box.right - from.x],
		[-dy, from.y - box.top],
		[dy, box.bottom - from.y],
	] as const) {
		if (Math.abs(p) < 1e-9) {
			if (q <= 0) return false;
			continue;
		}
		const r = q / p;
		if (p < 0) low = Math.max(low, r);
		else high = Math.min(high, r);
		if (low >= high) return false;
	}
	return high - low > 1e-6;
}

/** Whether a segment enters a polygon: crosses its outline or starts or ends inside it. */
function segmentMeetsPolygon(
	from: Point,
	to: Point,
	polygon: readonly Point[],
	bounds: SankeyBox = polygonBounds(polygon),
): boolean {
	if (
		!segmentMeetsBox(from, to, {
			left: bounds.left - 0.01,
			top: bounds.top - 0.01,
			right: bounds.right + 0.01,
			bottom: bounds.bottom + 0.01,
		})
	)
		return false;
	if (sankeyPointInPolygon(from, polygon) || sankeyPointInPolygon(to, polygon)) return true;
	for (let index = 0; index < polygon.length; index += 1)
		if (segmentsIntersect(from, to, polygon[index]!, polygon[(index + 1) % polygon.length]!))
			return true;
	return false;
}

function segmentsIntersect(a: Point, b: Point, c: Point, d: Point): boolean {
	const cross = (p: Point, q: Point, r: Point) =>
		(q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
	const d1 = cross(c, d, a);
	const d2 = cross(c, d, b);
	const d3 = cross(a, b, c);
	const d4 = cross(a, b, d);
	return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

export function sankeyPointInPolygon(point: Point, polygon: readonly Point[]): boolean {
	let inside = false;
	for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
		const a = polygon[i]!;
		const b = polygon[j]!;
		if (
			a.y > point.y !== b.y > point.y &&
			point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
		)
			inside = !inside;
	}
	return inside;
}

/** Whether a box's interior meets a polygon's interior (touching edges do not count). */
export function sankeyBoxMeetsPolygon(
	box: SankeyBox,
	polygon: readonly Point[],
	bounds: SankeyBox = polygonBounds(polygon),
): boolean {
	if (!sankeyBoxesOverlap(box, bounds)) return false;
	const inner = {
		left: box.left + 0.01,
		top: box.top + 0.01,
		right: box.right - 0.01,
		bottom: box.bottom - 0.01,
	};
	if (inner.left >= inner.right || inner.top >= inner.bottom) return false;
	const corners = [
		{ x: inner.left, y: inner.top },
		{ x: inner.right, y: inner.top },
		{ x: inner.right, y: inner.bottom },
		{ x: inner.left, y: inner.bottom },
	];
	if (corners.some((corner) => sankeyPointInPolygon(corner, polygon))) return true;
	for (let i = 0; i < polygon.length; i += 1) {
		const a = polygon[i]!;
		const b = polygon[(i + 1) % polygon.length]!;
		if (a.x > inner.left && a.x < inner.right && a.y > inner.top && a.y < inner.bottom) return true;
		if (Math.max(a.x, b.x) <= inner.left || Math.min(a.x, b.x) >= inner.right) continue;
		if (Math.max(a.y, b.y) <= inner.top || Math.min(a.y, b.y) >= inner.bottom) continue;
		for (let edge = 0; edge < 4; edge += 1)
			if (segmentsIntersect(a, b, corners[edge]!, corners[(edge + 1) % 4]!)) return true;
	}
	return false;
}

/**
 * Whether a value fits at `box`: clear of labels, leaders and bars, and of every
 * other band by `margin`. A value beside its band at either end keeps to its stack
 * (margin 0); one along the curves, where bands pass and cross, keeps its distance.
 */
function clear(room: ValueRoom, box: SankeyBox, own: number, margin = 0) {
	const reach = {
		left: box.left - margin,
		top: box.top - margin,
		right: box.right + margin,
		bottom: box.bottom + margin,
	};
	return (
		!room.placed.some((other) => sankeyBoxesOverlap(box, other, 2)) &&
		!room.leaders.some(([from, to]) => segmentMeetsBox(from, to, box)) &&
		!room.bars.some((bar) => sankeyBoxesOverlap(box, bar, 2)) &&
		!room.outlines.some(
			({ band, bounds }) => band.index !== own && sankeyBoxMeetsPolygon(reach, band.points, bounds),
		)
	);
}

function leaderClear(room: ValueRoom, from: Point, to: Point) {
	return ![...room.placed, ...room.bars].some((box) => segmentMeetsBox(from, to, box));
}

function valueAt(graph: SankeyGraph, index: number, left: number, top: number): SankeyText {
	const text = graph.flowText[index]!;
	return {
		...text,
		fontSize: SANKEY_VALUE_FONT,
		align: "center",
		box: { left, top, right: left + text.width, bottom: top + text.height },
	};
}

/** Where a segment's curve starts and ends, between its straight leads. */
function curveSpan(plan: SankeyPlan, columnX: readonly number[], segment: Segment) {
	const gap = segment.from.column;
	return [
		columnX[gap]! + SANKEY_NODE_WIDTH + plan.leadOut[gap]!,
		columnX[gap + 1]! - plan.leadIn[gap]!,
	] as const;
}

/**
 * Flow values: inside the band on its lead into the target when the band is thick
 * enough; otherwise just above or below it wherever that is clear.
 */
export function placeValues(
	graph: SankeyGraph,
	plan: SankeyPlan,
	columnX: readonly number[],
	nodes: readonly SankeyLayoutNode[],
	bands: readonly DrawnBand[],
) {
	const room: ValueRoom = {
		placed: nodes.map((node) => node.knockout ?? node.text.box),
		bars: nodes.map((node) => ({
			left: node.x,
			top: node.y,
			right: node.x + node.width,
			bottom: node.y + node.height,
		})),
		outlines: bands.map((band) => ({ band, bounds: polygonBounds(band.points) })),
		leaders: [],
	};
	let crowded = 0;
	let unplaced = 0;
	const insides = bands.map((band) => {
		const text = graph.flowText[band.index]!;
		const right = columnX[graph.columnOf.get(band.target)!]! - SANKEY_LABEL_GAP;
		return valueAt(
			graph,
			band.index,
			right - text.width,
			band.targetTop + (band.width - text.height) / 2,
		);
	});
	const thick = (band: DrawnBand) => band.width >= graph.flowText[band.index]!.height + 2;
	// Values inside thick bands are fixed first, so no value or leader placed before
	// one of them lands on it.
	for (const band of bands) if (thick(band)) room.placed.push(insides[band.index]!.box);
	const texted = bands.map((band): SankeyLayoutBand => {
		const inside = insides[band.index]!;
		if (thick(band)) return { ...band, text: inside };
		const found = valueBeside(graph, plan, columnX, room, band, inside);
		if (found) {
			room.placed.push(found.box);
			return { ...band, text: found };
		}
		// Last resort: the nearest clear spot, on a short leader from the band's middle
		// that crosses no label or bar and as few other bands as it can.
		crowded += 1;
		const anchors = leaderAnchors(plan, columnX, graph.chains[band.index]!, band);
		// Nowhere near: the nearest clear spot anywhere around the diagram. Once one value
		// in a drawing has none, the drawing reflows or is rejected, so the rest skip this search.
		const best =
			leaderSpot(graph, room, band, anchors) ??
			(unplaced === 0 ? gridSpot(graph, room, band, anchors[0]!) : undefined);
		if (!best) unplaced += 1;
		const chosen = best ?? {
			text: inside,
			leader: undefined,
		};
		room.placed.push(chosen.text.box);
		if (chosen.leader) room.leaders.push(chosen.leader);
		return {
			...band,
			text: chosen.text,
			...(chosen.leader
				? {
						leader: [
							{ x: round(chosen.leader[0].x), y: round(chosen.leader[0].y) },
							{ x: round(chosen.leader[1].x), y: round(chosen.leader[1].y) },
						] as const,
					}
				: {}),
		};
	});
	return { bands: texted, crowded, unplaced };
}

/**
 * A clear spot beside the band where it meets its target, then its source, then along
 * its curves; failing those, inside the band if that is clear.
 */
function valueBeside(
	graph: SankeyGraph,
	plan: SankeyPlan,
	columnX: readonly number[],
	room: ValueRoom,
	band: DrawnBand,
	inside: SankeyText,
): SankeyText | undefined {
	const text = graph.flowText[band.index]!;
	const right = columnX[graph.columnOf.get(band.target)!]! - SANKEY_LABEL_GAP;
	const chain = graph.chains[band.index]!;
	const sourceLeft = columnX[chain[0]!.from.column]! + SANKEY_NODE_WIDTH + SANKEY_LABEL_GAP;
	const ends: SankeyText[] = [
		valueAt(graph, band.index, right - text.width, band.targetTop - text.height - 1),
		valueAt(graph, band.index, right - text.width, band.targetTop + band.width + 1),
		valueAt(graph, band.index, sourceLeft, band.sourceTop - text.height - 1),
		valueAt(graph, band.index, sourceLeft, band.sourceTop + band.width + 1),
	];
	const candidates: SankeyText[] = [];
	for (const t of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9])
		for (const segment of chain) {
			const [x0, x1] = curveSpan(plan, columnX, segment);
			const y0 = sourceTop(plan, segment);
			const y1 = targetTop(plan, segment);
			const middle = curvePoint(x0, y0, x1, y1, t);
			const left = middle.x - text.width / 2;
			// The curve climbs or falls monotonically, so its ends bound it over the box.
			const ys = [left, left + text.width].map((px) => curveYAt(x0, y0, x1, y1, px));
			candidates.push(
				valueAt(graph, band.index, left, Math.min(...ys) - text.height - 2),
				valueAt(graph, band.index, left, Math.max(...ys) + band.width + 2),
			);
		}
	return (
		ends.find((candidate) => clear(room, candidate.box, band.index)) ??
		candidates.find((candidate) => clear(room, candidate.box, band.index, MID_CLEARANCE)) ??
		(clear(room, inside.box, band.index) ? inside : undefined)
	);
}

/** Points along the middle of a band's curves that a leader may start from, best first. */
function leaderAnchors(
	plan: SankeyPlan,
	columnX: readonly number[],
	chain: readonly Segment[],
	band: DrawnBand,
): Point[] {
	const anchors: Point[] = [];
	for (const t of [0.5, 0.3, 0.7])
		for (const segment of chain) {
			const [x0, x1] = curveSpan(plan, columnX, segment);
			const point = curvePoint(x0, sourceTop(plan, segment), x1, targetTop(plan, segment), t);
			anchors.push({ x: point.x, y: point.y + band.width / 2 });
		}
	return anchors;
}

/** Where a leader from `anchor` meets a value's box: its nearest edge. */
function leaderEnd(anchor: Point, box: SankeyBox): Point {
	return {
		x: Math.min(Math.max(anchor.x, box.left), box.right),
		y: Math.min(Math.max(anchor.y, box.top - 1), box.bottom + 1),
	};
}

/** The clear spot in the smallest ring around an anchor whose leader crosses the fewest other bands. */
function leaderSpot(
	graph: SankeyGraph,
	room: ValueRoom,
	band: DrawnBand,
	anchors: readonly Point[],
): LeaderSpot | undefined {
	const text = graph.flowText[band.index]!;
	let best: (LeaderSpot & { readonly crossed: number }) | undefined;
	for (const radius of LEADER_RADII) {
		for (const anchor of anchors)
			for (let step = 0; step < 16; step += 1) {
				const angle = (step * Math.PI) / 8;
				const center = {
					x: anchor.x + radius * Math.cos(angle) * 1.6,
					y: anchor.y + radius * Math.sin(angle),
				};
				const candidate = valueAt(
					graph,
					band.index,
					center.x - text.width / 2,
					center.y - text.height / 2,
				);
				if (!clear(room, candidate.box, band.index, MID_CLEARANCE)) continue;
				const end = leaderEnd(anchor, candidate.box);
				if (!leaderClear(room, anchor, end)) continue;
				const crossed = room.outlines.filter(
					({ band: other, bounds }) =>
						other.index !== band.index && segmentMeetsPolygon(anchor, end, other.points, bounds),
				).length;
				if (!best || crossed < best.crossed)
					best = { text: candidate, leader: [anchor, end], crossed };
			}
		if (best) break;
	}
	return best;
}

/** The nearest clear spot anywhere around the diagram, on a grid of bounded size. */
function gridSpot(
	graph: SankeyGraph,
	room: ValueRoom,
	band: DrawnBand,
	anchor: Point,
): LeaderSpot | undefined {
	const text = graph.flowText[band.index]!;
	const extent = [
		...room.bars,
		...room.placed,
		...room.outlines.map((outline) => outline.bounds),
	].reduce((all, box) => ({
		left: Math.min(all.left, box.left),
		top: Math.min(all.top, box.top),
		right: Math.max(all.right, box.right),
		bottom: Math.max(all.bottom, box.bottom),
	}));
	const spots: Point[] = [];
	const spanX = extent.right - extent.left + text.width + 16;
	const spanY = extent.bottom - extent.top + text.height + 16;
	const step = Math.max(8, Math.sqrt((spanX * spanY) / GRID_SPOTS));
	for (let y = extent.top - text.height - 8; y <= extent.bottom + 8; y += step)
		for (let x = extent.left - text.width - 8; x <= extent.right + 8; x += step)
			spots.push({ x, y });
	spots.sort(
		(a, b) =>
			Math.hypot(a.x + text.width / 2 - anchor.x, a.y + text.height / 2 - anchor.y) -
			Math.hypot(b.x + text.width / 2 - anchor.x, b.y + text.height / 2 - anchor.y),
	);
	for (const spot of spots) {
		const candidate = valueAt(graph, band.index, spot.x, spot.y);
		if (!clear(room, candidate.box, band.index, MID_CLEARANCE)) continue;
		const end = leaderEnd(anchor, candidate.box);
		if (!leaderClear(room, anchor, end)) continue;
		return { text: candidate, leader: [anchor, end] };
	}
	return undefined;
}
