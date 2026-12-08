import type { RoutePoint } from "../../orthogonal-routes/route-types";
import { PADDING, type Box, type Chart } from "./chart-plan";
import type { DependencyRoute } from "./dependency-routes/routing-state";
import { axisCount, placeTodayAndTitle } from "./place-axis";
import { placeArrows, placePhases, placeTasks } from "./place-rows";
import { placeRules } from "./place-rules";
import { ChartPlacer, placedBounds, round, type PlacedItem } from "./placed-items";

/** Every text, mark, rule and arrow at its place on the canvas, in drawing order, and the canvas size. */
export interface PlacedGantt {
	readonly items: readonly PlacedItem[];
	readonly width: number;
	readonly height: number;
}

export function placeGanttChart(
	chart: Chart,
	markBoxes: ReadonlyMap<string, Box>,
	routes: readonly DependencyRoute[],
): PlacedGantt {
	const placer = new ChartPlacer();
	placePhases(placer, chart);
	placeTasks(placer, chart, markBoxes);
	placeArrows(placer, routes);
	// The bottom axis, placed only when the budget allows, takes as many items as the top one.
	const bottomAxisCount = axisCount(placer, chart, "top");
	const headerTop = placeTodayAndTitle(placer, chart);
	placeRules(placer, chart, markBoxes, headerTop, bottomAxisCount);
	return framed(placer.items);
}

function framed(items: readonly PlacedItem[]): PlacedGantt {
	const box = placedBounds(items);
	const dx = PADDING - box.left;
	const dy = PADDING - box.top;
	const shift = (point: RoutePoint) => ({ x: round(point.x + dx), y: round(point.y + dy) });
	return {
		items: items.map((item): PlacedItem => {
			if (item.kind === "line" || item.kind === "arrow")
				return { ...item, points: item.points.map(shift) };
			return { ...item, x: round(item.x + dx), y: round(item.y + dy) };
		}),
		width: Math.ceil(box.right - box.left + PADDING * 2),
		height: Math.ceil(box.bottom - box.top + PADDING * 2),
	};
}
