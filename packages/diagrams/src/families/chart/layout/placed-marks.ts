import { type CanvasPoint as Point } from "@sketchi/drawing";
import { LINE_HEIGHT, type Measured } from "../../measure-text";
import { type ChartDiagram } from "../document";

export interface Box {
	readonly left: number;
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
}

export interface MarkBox {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

export type TextTone = "ink" | "muted" | { readonly onSeries: number };

export type TextAlign = "center" | "left" | "right";

export interface PlacedText {
	readonly kind: "text";
	readonly id: string;
	readonly text: Measured;
	readonly center: Point;
	readonly fontSize: number;
	readonly align: TextAlign;
	readonly tone: TextTone;
	readonly groupId?: string;
}

export type LineRole = "grid" | "baseline" | "axis" | "leader" | "series";

export interface PlacedLine {
	readonly kind: "line";
	readonly id: string;
	readonly from: Point;
	readonly to: Point;
	readonly role: LineRole;
	readonly series?: number;
	readonly groupId?: string;
}

type ShapeRole = "bar" | "stacked-bar" | "legend-key" | "marker" | "hollow-marker" | "slice";

export interface PlacedShape {
	readonly kind: "shape";
	readonly nodeId: string;
	readonly outline: "rectangle" | "diamond" | "ellipse";
	readonly box: MarkBox;
	readonly label: string;
	readonly role: ShapeRole;
	readonly series: number;
	readonly groupId: string;
}

export interface PlacedPolygon {
	readonly kind: "polygon";
	readonly nodeId: string;
	readonly box: MarkBox;
	readonly relativePoints: readonly Point[];
	readonly label: string;
	readonly role: ShapeRole;
	readonly series: number;
	readonly groupId: string;
}

export type ChartMark = PlacedText | PlacedLine | PlacedShape | PlacedPolygon;

export function round(value: number): number {
	return Math.round(value * 100) / 100;
}

export function overlaps(a: Box, b: Box, gap = 0): boolean {
	return (
		a.left < b.right + gap &&
		b.left < a.right + gap &&
		a.top < b.bottom + gap &&
		b.top < a.bottom + gap
	);
}

export function seriesName(diagram: ChartDiagram, index: number): string {
	return diagram.series[index]?.name ?? diagram.title;
}

export function dataPointLabel(
	diagram: ChartDiagram,
	category: number,
	series: number,
	valueText: string,
): string {
	return `${diagram.categories[category]} · ${seriesName(diagram, series)}: ${valueText}`;
}

export function isRule(mark: ChartMark): mark is PlacedLine {
	return mark.kind === "line" && mark.role !== "leader" && mark.role !== "series";
}

export interface ShapeStyle {
	readonly role: ShapeRole;
	readonly series: number;
	readonly groupId: string;
}

export class MarkSheet {
	readonly marks: ChartMark[] = [];
	/** Every text box placed, for collision-free placement. */
	readonly textBoxes: Box[] = [];

	/** Text whose box spans [left, left + width] × [top, top + height]. */
	text(
		id: string,
		value: Measured,
		left: number,
		top: number,
		fontSize: number,
		tone: TextTone,
		align: TextAlign = "center",
		groupId?: string,
	): Box {
		const box = { left, top, right: left + value.width, bottom: top + value.height };
		this.marks.push({
			kind: "text",
			id,
			text: value,
			center: { x: round(left + value.width / 2), y: round(top + value.height / 2) },
			fontSize,
			align,
			tone,
			...(groupId === undefined ? {} : { groupId }),
		});
		this.textBoxes.push(box);
		return box;
	}

	line(
		id: string,
		from: Point,
		to: Point,
		role: LineRole,
		owner: { readonly series?: number; readonly groupId?: string } = {},
	): void {
		this.marks.push({
			kind: "line",
			id,
			from: { x: round(from.x), y: round(from.y) },
			to: { x: round(to.x), y: round(to.y) },
			role,
			...owner,
		});
	}

	shape(
		nodeId: string,
		outline: PlacedShape["outline"],
		box: MarkBox,
		label: string,
		style: ShapeStyle,
	): void {
		this.marks.push({
			kind: "shape",
			nodeId,
			outline,
			box: {
				x: round(box.x),
				y: round(box.y),
				width: round(Math.max(box.width, 0.5)),
				height: round(Math.max(box.height, 0.5)),
			},
			label,
			...style,
		});
	}

	polygon(nodeId: string, points: readonly Point[], label: string, style: ShapeStyle): void {
		const xs = points.map((point) => point.x);
		const ys = points.map((point) => point.y);
		const x = Math.min(...xs);
		const y = Math.min(...ys);
		this.marks.push({
			kind: "polygon",
			nodeId,
			box: {
				x: round(x),
				y: round(y),
				width: round(Math.max(Math.max(...xs) - x, 0.5)),
				height: round(Math.max(Math.max(...ys) - y, 0.5)),
			},
			relativePoints: points.map((point) => ({ x: round(point.x - x), y: round(point.y - y) })),
			label,
			...style,
		});
	}
}

export function marksBounds(marks: readonly ChartMark[]): Box {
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
	for (const mark of marks) {
		if (mark.kind === "line") {
			for (const point of [mark.from, mark.to]) include(point.x, point.y, point.x, point.y);
		} else if (mark.kind === "text") {
			const width = mark.text.width;
			const height = mark.text.text.split("\n").length * mark.fontSize * LINE_HEIGHT;
			include(
				mark.center.x - width / 2,
				mark.center.y - height / 2,
				mark.center.x + width / 2,
				mark.center.y + height / 2,
			);
		} else {
			include(mark.box.x, mark.box.y, mark.box.x + mark.box.width, mark.box.y + mark.box.height);
		}
	}
	return { left, top, right, bottom };
}
