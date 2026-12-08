import { type Measured } from "../../measure-text";
import { type QuadrantKey } from "../document";
import {
	boxAt,
	DOT_GAP,
	labelSpot,
	overlaps,
	spotsConflict,
	type LabelSpot,
	type QuadrantBox,
} from "./label-search";
import { NAME_FONT, wrapped } from "./text-metrics";

export const NAME_PAD = 10;
const NAME_HALO = 24;
const NAME_WRAP_COST = 40;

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
		if (text.width > room.right - room.left || text.height > room.bottom - room.top) continue;
		const spanX = room.right - room.left - text.width;
		const spanY = room.bottom - room.top - text.height;
		for (let dy = 0; dy <= spanY + 1e-9; dy += Math.max(4, spanY / 40) || 1) {
			for (let dx = 0; dx <= spanX + 1e-9; dx += Math.max(4, spanX / 40) || 1) {
				const x = left ? room.left + dx : room.right - text.width - dx;
				const y = top ? room.top + dy : room.bottom - text.height - dy;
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
	return { text: fallback!.text, box: fallback!.box, clear: fallback!.hits === 0 };
}
