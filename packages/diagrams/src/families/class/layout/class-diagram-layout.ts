import {
	type ClassBox,
	MEMBER_FONT_SIZE,
	MEMBER_ROW,
	type PlacedClassBox,
	placeClassBox,
} from "./class-boxes";
import { LABEL_FONT_SIZE, type PlacedLabel, type RelationshipRoute } from "./relationship-labels";

export const CANVAS_PADDING = 48;

interface Point {
	readonly x: number;
	readonly y: number;
}

export interface PlacedLabelText {
	readonly id: string;
	readonly text: string;
	readonly x: number;
	readonly y: number;
	readonly maxWidth: number;
	readonly groupId: string | undefined;
}

export interface ClassDiagramLayout {
	readonly width: number;
	readonly height: number;
	readonly boxes: readonly PlacedClassBox[];
	readonly routes: readonly (readonly Point[])[];
	readonly labels: readonly PlacedLabelText[];
}

export function layoutClassDiagram(
	classIds: readonly string[],
	boxes: ReadonlyMap<string, ClassBox>,
	frames: ReadonlyMap<
		string,
		{ readonly x: number; readonly y: number; readonly width: number; readonly height: number }
	>,
	routes: readonly RelationshipRoute[],
	labels: readonly PlacedLabel[],
): ClassDiagramLayout {
	const placed = classIds.map((id) => placeClassBox(boxes.get(id)!, frames.get(id)!));
	const texts = labels.map(({ id, text, rect, groupId }): PlacedLabelText => ({
		id,
		text,
		x: (rect.left + rect.right) / 2,
		y: (rect.top + rect.bottom) / 2,
		maxWidth: rect.right - rect.left,
		groupId,
	}));
	const corners = [
		...routes.flatMap((route) => route.points),
		...placed.flatMap(boxCorners),
		...texts.flatMap((label) =>
			textCorners(label.x, label.y, label.maxWidth, label.text, LABEL_FONT_SIZE, 1.35),
		),
	];
	const [minX, minY] = [Math.min(...corners.map((p) => p.x)), Math.min(...corners.map((p) => p.y))];
	const [dx, dy] = [Math.max(0, CANVAS_PADDING - minX), Math.max(0, CANVAS_PADDING - minY)].map(
		Math.ceil,
	) as [number, number];
	return {
		width: Math.max(...corners.map((p) => p.x)) + dx + CANVAS_PADDING,
		height: Math.max(...corners.map((p) => p.y)) + dy + CANVAS_PADDING,
		boxes: placed.map((box) => shiftedBox(box, dx, dy)),
		routes: routes.map((route) =>
			dx === 0 && dy === 0 ? route.points : route.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
		),
		labels: texts.map((label) => ({ ...label, x: label.x + dx, y: label.y + dy })),
	};
}

function boxCorners(box: PlacedClassBox): Point[] {
	return [
		{ x: box.x, y: box.y },
		{ x: box.x + box.width, y: box.y + box.height },
		{ x: box.x, y: box.y },
		{ x: box.x + box.width, y: box.y + box.nameBandHeight },
		{ x: box.x, y: box.methodsTop },
		{ x: box.x + box.width, y: box.methodsTop + box.methodsHeight },
		...[box.attributesText, box.methodsText].flatMap((spot) =>
			spot === undefined
				? []
				: textCorners(
						spot.x,
						spot.y,
						spot.width,
						spot.text,
						MEMBER_FONT_SIZE,
						MEMBER_ROW / MEMBER_FONT_SIZE,
					),
		),
	];
}

function textCorners(
	x: number,
	y: number,
	maxWidth: number,
	text: string,
	fontSize: number,
	lineHeight: number,
): Point[] {
	const half = maxWidth / 2;
	const lines = text.split("\n").length;
	const tall = (lines * fontSize * lineHeight) / 2;
	return [
		{ x: x - half, y: y - tall },
		{ x: x + half, y: y + tall },
	];
}

function shiftedBox(box: PlacedClassBox, dx: number, dy: number): PlacedClassBox {
	const shift = <T extends Point>(spot: T): T => ({ ...spot, x: spot.x + dx, y: spot.y + dy });
	return {
		...box,
		x: box.x + dx,
		y: box.y + dy,
		methodsTop: box.methodsTop + dy,
		name: shift(box.name),
		attributesText: box.attributesText && shift(box.attributesText),
		methodsText: box.methodsText && shift(box.methodsText),
	};
}
