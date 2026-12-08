import {
	type CanvasLineElement as LineSceneElement,
	type CanvasPoint,
	type CanvasElement as SceneElement,
} from "@sketchi/drawing";

export interface RuleBox {
	readonly left: number;
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
}

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * The stretches of one axis-aligned rule (a gridline, baseline or axis) left
 * after cutting it wherever it would run behind a text box, so no rule crosses
 * a label. Undefined when the rule is not axis-aligned or crosses nothing.
 */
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

/**
 * Break axis-aligned rules wherever they would run behind a text box. Each kept
 * stretch keeps the rule's style; the first keeps its id and later ones get `:<n>`.
 * Returns the replacements by original id; rules that cross nothing are absent.
 */
export function breakRulesUnderText(
	elements: readonly SceneElement[],
	boxes: readonly RuleBox[],
	isRule: (id: string) => boolean,
	clearance = 2,
): Map<string, LineSceneElement[]> {
	const replaced = new Map<string, LineSceneElement[]>();
	for (const element of elements) {
		if (element.type !== "line" || !isRule(element.id) || element.points.length !== 2) continue;
		const stretches = ruleStretchesClearOfText(
			element.points[0],
			element.points[1],
			boxes,
			clearance,
		);
		if (!stretches) continue;
		replaced.set(
			element.id,
			stretches.map((points, index) => ({
				...element,
				id: index === 0 ? element.id : `${element.id}:${index}`,
				points,
			})),
		);
	}
	return replaced;
}
