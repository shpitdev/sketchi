import {
	type CanvasLineElement as LineSceneElement,
	type CanvasShapeElement as NodeSceneElement,
	type CanvasElement as SceneElement,
	type CanvasTextElement as TextSceneElement,
} from "@sketchi/drawing";
import {
	type ChartMark,
	type PlacedLine,
	type PlacedPolygon,
	type PlacedShape,
	type PlacedText,
} from "../layout/placed-marks";
import { BASELINE_COLOR, GRID_COLOR, INK, MUTED_INK, textOn } from "./chart-palette";

const CHART_MARK_ROLE = "chart-mark";

export type Layer = "back" | "middle" | "front";

export interface ChartPaint {
	readonly colors: readonly string[];
	readonly surface: string;
}

export interface PaintedMark {
	readonly element: SceneElement;
	readonly layer: Layer;
}

const groupIds = (groupId: string | undefined) =>
	groupId === undefined ? {} : { groupIds: [groupId] };

function paintText(mark: PlacedText, paint: ChartPaint): PaintedMark {
	const color =
		mark.tone === "ink"
			? INK
			: mark.tone === "muted"
				? MUTED_INK
				: textOn(paint.colors[mark.tone.onSeries]!);
	return {
		element: {
			type: "text",
			id: mark.id,
			x: mark.center.x,
			y: mark.center.y,
			text: mark.text.text,
			fontSize: mark.fontSize,
			maxWidth: mark.text.width,
			textAlign: mark.align,
			textColor: color,
			...groupIds(mark.groupId),
		} satisfies TextSceneElement,
		layer: "front",
	};
}

function lineStyle(mark: PlacedLine, paint: ChartPaint): Partial<LineSceneElement> {
	switch (mark.role) {
		case "grid":
			return { strokeColor: GRID_COLOR };
		case "baseline":
			return { strokeColor: BASELINE_COLOR, strokeWidth: 2 };
		case "axis":
			return { strokeColor: BASELINE_COLOR };
		case "leader":
			return { strokeColor: MUTED_INK, ...groupIds(mark.groupId) };
		case "series":
			return {
				strokeColor: paint.colors[mark.series!]!,
				strokeWidth: 2,
				...groupIds(mark.groupId),
			};
	}
}

function paintLine(mark: PlacedLine, paint: ChartPaint): PaintedMark {
	return {
		element: {
			type: "line",
			id: mark.id,
			points: [mark.from, mark.to],
			roughness: 0,
			strokeWidth: 1,
			...lineStyle(mark, paint),
		} satisfies LineSceneElement,
		layer: mark.role === "grid" ? "back" : "middle",
	};
}

function shapeStyle(
	mark: PlacedShape | PlacedPolygon,
	paint: ChartPaint,
): Partial<NodeSceneElement> {
	const color = paint.colors[mark.series]!;
	const group = { groupIds: [mark.groupId] };
	switch (mark.role) {
		case "bar":
		case "legend-key":
			return { fillColor: color, strokeColor: color, ...group };
		case "stacked-bar":
		case "slice":
			return { fillColor: color, strokeColor: paint.surface, strokeWidth: 2, ...group };
		case "marker":
			return { strokeColor: paint.surface, strokeWidth: 1, fillColor: color, ...group };
		case "hollow-marker":
			return { strokeColor: color, strokeWidth: 2, fillColor: paint.surface, ...group };
	}
}

function shapeLayer(mark: PlacedShape | PlacedPolygon): Layer {
	return mark.role === "marker" || mark.role === "hollow-marker" ? "front" : "middle";
}

function paintShape(mark: PlacedShape, paint: ChartPaint): PaintedMark {
	return {
		element: {
			type: "node",
			id: `node:${mark.nodeId}`,
			nodeId: mark.nodeId,
			rendererRole: CHART_MARK_ROLE,
			shape: mark.outline,
			...mark.box,
			label: mark.label,
			roughness: 0,
			fillStyle: "solid",
			strokeWidth: 1,
			...shapeStyle(mark, paint),
		} satisfies NodeSceneElement,
		layer: shapeLayer(mark),
	};
}

function paintPolygon(mark: PlacedPolygon, paint: ChartPaint): PaintedMark {
	const [first, second, third, ...rest] = mark.relativePoints;
	return {
		element: {
			type: "node",
			id: `node:${mark.nodeId}`,
			nodeId: mark.nodeId,
			rendererRole: CHART_MARK_ROLE,
			shape: "polygon",
			points: [first!, second!, third!, ...rest],
			...mark.box,
			label: mark.label,
			roughness: 0,
			fillStyle: "solid",
			strokeWidth: 1,
			...shapeStyle(mark, paint),
		} satisfies NodeSceneElement,
		layer: shapeLayer(mark),
	};
}

export function paintMark(mark: ChartMark, paint: ChartPaint): PaintedMark {
	switch (mark.kind) {
		case "text":
			return paintText(mark, paint);
		case "line":
			return paintLine(mark, paint);
		case "shape":
			return paintShape(mark, paint);
		case "polygon":
			return paintPolygon(mark, paint);
	}
}
