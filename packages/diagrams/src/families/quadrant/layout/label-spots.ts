import { type CanvasPoint as ScenePoint } from "@sketchi/drawing";
import { type Measured } from "../../measure-text";
import * as geometry from "./geometry";
import { type QuadrantBox } from "./geometry";

// Vitest's module runner reads every named import through a getter. The label search calls
// these millions of times, so they are bound once here; quadrant-fuzz runs twice as long without.
const {
	boxAt,
	overlaps,
	QUADRANT_DOT_SIZE,
	quadrantSegmentHitsBox,
	quadrantSegmentsCross,
	segmentDistance,
} = geometry;

/** Clear space between two texts, and between a text and a dot. */
export const TEXT_GAP = 3;
export const DOT_GAP = 2;
/** Labels keep this far from either divider, which always runs whole. */
export const DIVIDER_GAP = 3;
/** Leaders keep their far halves this far apart, so each reads as its own line. */
const LEADER_SPACING = 5;
/** In a plot too crowded for clean leaders, a leader may pass over a dot at this cost. */
export const LEADER_OVER_DOT_COST = 120;
/** Leaders reach at most this far; a label farther away no longer reads as its dot's. */
export const LEADER_REACH = 300;
/** Spots beside a dot cost their rank; a clump's column, then a leader, cost more. */
export const COLUMN_COST = 20;
export const LEADER_COST = 30;
/** A spot beside a dot that reads as another dot's waits behind every leader straight away in reach. */
export const MISREAD_COST = LEADER_COST + LEADER_REACH;

/** Label spots beside a dot, in order of preference: right, left, above, below, then corners. */
export function besideDot(center: ScenePoint, text: Measured): QuadrantBox[] {
	const half = QUADRANT_DOT_SIZE / 2;
	const gap = half + 4;
	const corner = half + DOT_GAP + 1;
	const { x, y } = center;
	const { width, height } = text;
	return [
		boxAt(x + gap, y - height / 2, text),
		boxAt(x - gap - width, y - height / 2, text),
		boxAt(x - width / 2, y - half - DOT_GAP - 1 - height, text),
		boxAt(x - width / 2, y + half + DOT_GAP + 1, text),
		boxAt(x + corner, y - corner - height, text),
		boxAt(x - corner - width, y - corner - height, text),
		boxAt(x + corner, y + corner, text),
		boxAt(x - corner - width, y + corner, text),
	];
}

/** A label beside its dot keeps every other dot at least this much farther away. */
export const QUADRANT_NEAREST_MARGIN = 2;

/** How near a dot level with a label, or in line with it, reads as the label's own. */
const QUADRANT_PAIRING_REACH = 48;

/**
 * The other dot a label beside its own would read as. A reader pairs a label with a dot
 * level with its lines or in line under or over it, so a label off its own dot's row and
 * column misreads when another dot near it sits in one. A slack makes the test more lenient.
 */
export function quadrantMisreadDot(
	box: QuadrantBox,
	index: number,
	centers: readonly (ScenePoint | undefined)[],
	slack = 0,
): number | undefined {
	const own = centers[index];
	const radius = QUADRANT_DOT_SIZE / 2;
	if (
		!own ||
		(own.y + radius > box.top - slack && own.y - radius < box.bottom + slack) ||
		(own.x + radius > box.left - slack && own.x - radius < box.right + slack)
	)
		return undefined;
	// Another dot reads as the label's when its center sits within the label's lines, or under
	// or over the label clear of its ends, which may run past the text a reader sees.
	const level = (point: ScenePoint) => point.y > box.top + slack && point.y < box.bottom - slack;
	const inLine = (point: ScenePoint) =>
		point.x > box.left + radius + slack && point.x < box.right - radius - slack;
	const reach = QUADRANT_PAIRING_REACH - slack;
	const misread = centers.findIndex(
		(other, at) =>
			at !== index &&
			other !== undefined &&
			Math.hypot(other.x - own.x, other.y - own.y) >= 1 &&
			((level(other) && Math.max(box.left - other.x, other.x - box.right) <= reach) ||
				(inLine(other) && Math.max(box.top - other.y, other.y - box.bottom) <= reach)),
	);
	return misread === -1 ? undefined : misread;
}

/** A spot a label may take: beside its dot, or away from it on a leader. */
export interface LabelSpot {
	readonly box: QuadrantBox;
	readonly leader?: readonly [ScenePoint, ScenePoint];
	readonly cost: number;
	/** Other clumps' dots its leader passes over, in a plot too crowded for clean leaders. */
	readonly over: number;
	/** The box and its leader together, for a quick test that two spots are far apart. */
	readonly extent: QuadrantBox;
}

export function labelSpot(
	box: QuadrantBox,
	cost: number,
	leader?: readonly [ScenePoint, ScenePoint],
	over = 0,
): LabelSpot {
	const xs = [box.left, box.right, ...(leader ? [leader[0].x, leader[1].x] : [])];
	const ys = [box.top, box.bottom, ...(leader ? [leader[0].y, leader[1].y] : [])];
	return {
		box,
		cost,
		over,
		...(leader ? { leader } : {}),
		extent: {
			left: Math.min(...xs),
			top: Math.min(...ys),
			right: Math.max(...xs),
			bottom: Math.max(...ys),
		},
	};
}

export function spotsConflict(a: LabelSpot, b: LabelSpot): boolean {
	if (!overlaps(a.extent, b.extent, TEXT_GAP + 1)) return false;
	if (overlaps(a.box, b.box, TEXT_GAP)) return true;
	const padded = (box: QuadrantBox) => ({
		left: box.left - 1,
		top: box.top - 1,
		right: box.right + 1,
		bottom: box.bottom + 1,
	});
	if (a.leader && quadrantSegmentHitsBox(a.leader[0], a.leader[1], padded(b.box))) return true;
	if (b.leader && quadrantSegmentHitsBox(b.leader[0], b.leader[1], padded(a.box))) return true;
	if (!a.leader || !b.leader) return false;
	if (quadrantSegmentsCross(a.leader[0], a.leader[1], b.leader[0], b.leader[1])) return true;
	// Leaders that run alongside each other read as one line. Two may start close together,
	// fanning out of one clump, but their far halves keep apart.
	const trimmed = (leader: readonly [ScenePoint, ScenePoint]) => {
		const [from, to] = leader;
		return [{ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, to] as const;
	};
	const [p, q] = trimmed(a.leader);
	const [r, t] = trimmed(b.leader);
	if (
		Math.max(p.x, q.x) + LEADER_SPACING < Math.min(r.x, t.x) ||
		Math.max(r.x, t.x) + LEADER_SPACING < Math.min(p.x, q.x) ||
		Math.max(p.y, q.y) + LEADER_SPACING < Math.min(r.y, t.y) ||
		Math.max(r.y, t.y) + LEADER_SPACING < Math.min(p.y, q.y)
	)
		return false;
	return segmentDistance(p, q, r, t) < LEADER_SPACING;
}
