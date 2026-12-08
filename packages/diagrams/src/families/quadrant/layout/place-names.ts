import { type Measured } from "../../measure-text";
import { type QuadrantKey } from "../document";
import { boxAt, overlaps, type QuadrantBox } from "./geometry";
import { DOT_GAP, labelSpot, spotsConflict, type LabelSpot } from "./label-spots";
import { NAME_FONT, wrapped } from "./text-metrics";

export const NAME_PAD = 10;
/** A name keeps this far from every dot where it can, leaving room for the dot's label. */
const NAME_HALO = 24;
/** Wrapping a name onto more lines costs as much as sliding it this far along its edge. */
const NAME_WRAP_COST = 40;

/**
 * The quadrant's name in its outer corner, or the nearest spot clear of every
 * dot: along the quadrant's outer edge first, then anywhere inside it.
 */
export function placeName(
	name: string,
	key: QuadrantKey,
	quadrant: QuadrantBox,
	dots: readonly QuadrantBox[],
	wide: ReadonlySet<number>,
	taken: readonly LabelSpot[],
): { text: Measured; box: QuadrantBox; clear: boolean } {
	const top = key === "topLeft" || key === "topRight";
	const left = key === "topLeft" || key === "bottomLeft";
	const room = {
		left: quadrant.left + NAME_PAD,
		top: quadrant.top + NAME_PAD,
		right: quadrant.right - NAME_PAD,
		bottom: quadrant.bottom - NAME_PAD,
	};
	const candidates: { text: Measured; box: QuadrantBox; score: number }[] = [];
	for (const [lines, width] of [1, 1 / 2, 1 / 3].map(
		(share, at) => [at, (room.right - room.left) * share] as const,
	)) {
		const text = wrapped(name, width, NAME_FONT);
		// A name wider or taller than its quadrant's room fits nowhere at this size.
		if (text.width > room.right - room.left || text.height > room.bottom - room.top) continue;
		const spanX = room.right - room.left - text.width;
		const spanY = room.bottom - room.top - text.height;
		for (let dy = 0; dy <= spanY + 1e-9; dy += Math.max(4, spanY / 40) || 1) {
			for (let dx = 0; dx <= spanX + 1e-9; dx += Math.max(4, spanX / 40) || 1) {
				const x = left ? room.left + dx : room.right - text.width - dx;
				const y = top ? room.top + dy : room.bottom - text.height - dy;
				// Slide along the outer edge before wrapping, and wrap before moving in toward the center.
				candidates.push({
					text,
					box: boxAt(x, y, text),
					score: dx + 3 * dy + NAME_WRAP_COST * lines,
				});
				if (spanX === 0) break;
			}
			if (spanY === 0) break;
		}
	}
	candidates.sort((a, b) => a.score - b.score);
	// A name keeps room around each dot for its label where it can (more around a dot whose
	// label found no room), and clears every dot always.
	const free = (box: QuadrantBox, halo: boolean) =>
		!dots.some((dot, index) =>
			overlaps(box, dot, !halo ? DOT_GAP : wide.has(index) ? 3 * NAME_HALO : NAME_HALO),
		) && !taken.some((spot) => spotsConflict(spot, labelSpot(box, 0)));
	if (!candidates.length) {
		const text = wrapped(name, room.right - room.left, NAME_FONT);
		return { text, box: boxAt(room.left, room.top, text), clear: false };
	}
	const clear =
		candidates.find((candidate) => free(candidate.box, true)) ??
		candidates.find((candidate) => free(candidate.box, false));
	if (clear) return { text: clear.text, box: clear.box, clear: true };
	let fallback: { text: Measured; box: QuadrantBox; hits: number } | undefined;
	for (const candidate of candidates) {
		const hits = dots.filter((dot) => overlaps(candidate.box, dot, DOT_GAP)).length;
		if (!fallback || hits < fallback.hits) fallback = { ...candidate, hits };
	}
	// Clear of every dot, a name keeps its spot even over a clump's column, whose labels yield.
	return { text: fallback!.text, box: fallback!.box, clear: fallback!.hits === 0 };
}
