import { ruleStretchesClearOfText } from "../../lines-under-text";
import { LINE_HEIGHT, type Measured } from "../../measure-text";
import type { RoutePoint } from "../../orthogonal-routes/route-types";
import type { Box } from "./chart-plan";

export type PlacedTextRole =
	| "phase"
	| "phase-caption"
	| "task-label"
	| "task-caption"
	| "tick"
	| "band"
	| "today"
	| "title";

export interface PlacedText {
	readonly kind: "text";
	readonly id: string;
	readonly role: PlacedTextRole;
	readonly text: string;
	readonly x: number;
	readonly y: number;
	readonly maxWidth: number;
	readonly fontSize: number;
	readonly align: "center" | "left" | "right";
	readonly groupIds?: readonly string[];
}

export interface PlacedMark {
	readonly kind: "mark";
	readonly nodeId: string;
	readonly part: "bar" | "milestone" | "progress";
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
	readonly label: string;
	readonly color: string;
	readonly groupIds: readonly string[];
}

export type PlacedLineRole = "row-rule" | "grid" | "band-grid" | "band-edge" | "axis" | "today";

export interface PlacedLine {
	readonly kind: "line";
	readonly id: string;
	readonly role: PlacedLineRole;
	readonly points: readonly RoutePoint[];
}

export interface PlacedArrow {
	readonly kind: "arrow";
	readonly id: string;
	readonly from: string;
	readonly to: string;
	readonly points: readonly RoutePoint[];
}

export type PlacedItem = PlacedText | PlacedMark | PlacedLine | PlacedArrow;

export function round(value: number): number {
	return Math.round(value * 100) / 100;
}

export function roundPoint(point: RoutePoint): RoutePoint {
	return { x: round(point.x), y: round(point.y) };
}

export class ChartPlacer {
	readonly items: PlacedItem[] = [];
	readonly textBoxes: Box[] = [];

	text(
		id: string,
		role: PlacedTextRole,
		value: Measured,
		left: number,
		top: number,
		fontSize: number,
		align: PlacedText["align"],
		groupIds?: readonly string[],
	): void {
		this.items.push({
			kind: "text",
			id,
			role,
			text: value.text,
			x: round(left + value.width / 2),
			y: round(top + value.height / 2),
			maxWidth: value.width,
			fontSize,
			align,
			...(groupIds && { groupIds }),
		});
		this.textBoxes.push({ left, top, right: left + value.width, bottom: top + value.height });
	}

	line(id: string, role: PlacedLineRole, points: readonly RoutePoint[]): void {
		this.items.push({ kind: "line", id, role, points: points.map(roundPoint) });
	}

	mark(
		nodeId: string,
		part: PlacedMark["part"],
		box: { x: number; y: number; width: number; height: number },
		label: string,
		color: string,
		groupIds: readonly string[],
	): void {
		this.items.push({
			kind: "mark",
			nodeId,
			part,
			// Edges round as the routes ending on them do, so every endpoint lands on its mark.
			x: round(box.x),
			y: round(box.y),
			width: round(round(box.x + box.width) - round(box.x)),
			height: round(round(box.y + box.height) - round(box.y)),
			label,
			color,
			groupIds,
		});
	}

	breakRules(isRule: (line: PlacedLine) => boolean, boxes: readonly Box[] = this.textBoxes): void {
		const replaced = lineBreaks(this.items, boxes, isRule);
		if (!replaced.size) return;
		const items = this.items.flatMap((item): PlacedItem[] =>
			item.kind === "line" ? (replaced.get(item.id) ?? [item]) : [item],
		);
		this.items.splice(0, this.items.length, ...items);
	}
}

/** The pieces each rule breaks into around the boxes, by its id; a rule left whole has none. */
export function lineBreaks(
	items: readonly PlacedItem[],
	boxes: readonly Box[],
	isRule: (line: PlacedLine) => boolean,
): Map<string, PlacedLine[]> {
	const replaced = new Map<string, PlacedLine[]>();
	for (const item of items) {
		if (item.kind !== "line" || !isRule(item) || item.points.length !== 2) continue;
		const stretches = ruleStretchesClearOfText(item.points[0]!, item.points[1]!, boxes);
		if (!stretches) continue;
		replaced.set(
			item.id,
			stretches.map((points, index) => ({
				...item,
				id: index === 0 ? item.id : `${item.id}:${index}`,
				points,
			})),
		);
	}
	return replaced;
}

export function placedBounds(items: readonly PlacedItem[]): Box {
	let left = Infinity;
	let top = Infinity;
	let right = -Infinity;
	let bottom = -Infinity;
	const include = (x0: number, y0: number, x1: number, y1: number) => {
		left = Math.min(left, x0);
		top = Math.min(top, y0);
		right = Math.max(right, x1);
		bottom = Math.max(bottom, y1);
	};
	for (const item of items) {
		if (item.kind === "line" || item.kind === "arrow") {
			for (const point of item.points) include(point.x, point.y, point.x, point.y);
		} else if (item.kind === "text") {
			const height = item.text.split("\n").length * item.fontSize * LINE_HEIGHT;
			include(
				item.x - item.maxWidth / 2,
				item.y - height / 2,
				item.x + item.maxWidth / 2,
				item.y + height / 2,
			);
		} else {
			include(item.x, item.y, item.x + item.width, item.y + item.height);
		}
	}
	return { left, top, right, bottom };
}
