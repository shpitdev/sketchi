import { type CanvasPoint } from "@sketchi/drawing";

export interface RuleBox {
	readonly left: number;
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
}

const round = (value: number) => Math.round(value * 100) / 100;

export function ruleStretchesClearOfText(
	from: CanvasPoint,
	to: CanvasPoint,
	boxes: readonly RuleBox[],
	clearance = 2,
): [CanvasPoint, CanvasPoint][] | undefined {
	const horizontal = Math.abs(from.y - to.y) < 0.01;
	if (!horizontal && Math.abs(from.x - to.x) >= 0.01) return undefined;
	const fixed = horizontal ? from.y : from.x;
	const start = horizontal ? Math.min(from.x, to.x) : Math.min(from.y, to.y);
	const end = horizontal ? Math.max(from.x, to.x) : Math.max(from.y, to.y);
	const blocked = boxes
		.filter((box) =>
			horizontal
				? box.top - clearance < fixed && fixed < box.bottom + clearance
				: box.left - clearance < fixed && fixed < box.right + clearance,
		)
		.map((box) =>
			horizontal
				? [box.left - clearance, box.right + clearance]
				: [box.top - clearance, box.bottom + clearance],
		)
		.filter(([low, high]) => high! > start && low! < end)
		.toSorted((left, right) => left[0]! - right[0]!);
	if (!blocked.length) return undefined;
	const pieces: [number, number][] = [];
	let cursor = start;
	for (const [low, high] of blocked) {
		if (low! > cursor) pieces.push([cursor, Math.min(low!, end)]);
		cursor = Math.max(cursor, high!);
	}
	if (cursor < end) pieces.push([cursor, end]);
	return pieces
		.filter(([low, high]) => high - low >= 1)
		.map(([low, high]) =>
			horizontal
				? [
						{ x: round(low), y: fixed },
						{ x: round(high), y: fixed },
					]
				: [
						{ x: fixed, y: round(low) },
						{ x: fixed, y: round(high) },
					],
		);
}
