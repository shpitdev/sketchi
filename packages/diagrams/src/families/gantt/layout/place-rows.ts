import { ROUTE_APPROACH, ROUTE_VERTICAL_APPROACH } from "../../orthogonal-routes/search-grid";
import type { RoutePoint } from "../../orthogonal-routes/route-types";
import {
	CAPTION_FONT,
	COLUMN_GAP,
	LABEL_FONT,
	PHASE_FONT,
	type Box,
	type Chart,
} from "./chart-plan";
import type { DependencyRoute } from "./dependency-routes/routing-state";
import { roundPoint, type ChartPlacer, type PlacedArrow } from "./placed-items";

/** Each phase's name and span in the table. */
export function placePhases(placer: ChartPlacer, chart: Chart): void {
	for (const row of chart.rows) {
		if (row.kind !== "phase") continue;
		const { index, name, caption } = row.phase!;
		const middle = row.top + row.height / 2;
		const group = [`gantt:phase:${index}`];
		placer.text(
			`gantt:phase:${index}`,
			"phase",
			name,
			chart.columnLeft,
			middle - name.height / 2,
			PHASE_FONT,
			"left",
			group,
		);
		placer.text(
			`gantt:phase-caption:${index}`,
			"phase-caption",
			caption,
			-COLUMN_GAP - caption.width,
			middle - caption.height / 2,
			CAPTION_FONT,
			"right",
			group,
		);
	}
}

/** Bars and milestones in the plot; names and dates in the table. */
export function placeTasks(
	placer: ChartPlacer,
	chart: Chart,
	markBoxes: ReadonlyMap<string, Box>,
): void {
	for (const row of chart.rows) {
		if (row.kind !== "task") continue;
		const { task, schedule, color, label, caption } = row.task!;
		const middle = row.top + row.height / 2;
		const nodeId = `gantt:task:${task.id}`;
		// A bar and its completed part move together, and a row's name and dates together, so a bar
		// dragged to new dates in Excalidraw leaves the table as it is.
		const group = [nodeId];
		const cells = [`gantt:row:${task.id}`];
		const markBox = markBoxes.get(task.id)!;
		placer.mark(
			nodeId,
			schedule.milestone ? "milestone" : "bar",
			{
				x: markBox.left,
				y: markBox.top,
				width: markBox.right - markBox.left,
				height: markBox.bottom - markBox.top,
			},
			task.label,
			color,
			group,
		);
		const progress = task.progress ?? 0;
		const doneRight = markBox.left + ((markBox.right - markBox.left) * progress) / 100;
		if (!schedule.milestone && doneRight - markBox.left >= 1)
			placer.mark(
				`gantt:progress:${task.id}`,
				"progress",
				{
					x: markBox.left,
					y: markBox.top,
					width: doneRight - markBox.left,
					height: markBox.bottom - markBox.top,
				},
				`${task.label} · ${progress}%`,
				color,
				group,
			);
		placer.text(
			`gantt:label:${task.id}`,
			"task-label",
			label,
			chart.columnLeft + chart.indent,
			middle - label.height / 2,
			LABEL_FONT,
			"left",
			cells,
		);
		placer.text(
			`gantt:caption:${task.id}`,
			"task-caption",
			caption,
			-COLUMN_GAP - caption.width,
			middle - caption.height / 2,
			CAPTION_FONT,
			"right",
			cells,
		);
	}
}

export function placeArrows(placer: ChartPlacer, routes: readonly DependencyRoute[]): void {
	for (const dependency of routes) placer.items.push(dependencyArrow(dependency));
}

function dependencyArrow(dependency: DependencyRoute): PlacedArrow {
	return {
		kind: "arrow",
		id: `gantt:dependency:${escapeId(dependency.from)}:${escapeId(dependency.to)}`,
		from: dependency.from,
		to: dependency.to,
		points: withArrowheadRun(dependency.points).map(roundPoint),
	};
}

/**
 * Excalidraw sizes an arrowhead by its last run, so a dependency ends in a run
 * of its entry's approach length and heads draw alike.
 */
function withArrowheadRun(points: readonly RoutePoint[]): RoutePoint[] {
	const end = points.at(-1)!;
	const before = points.at(-2)!;
	const length = Math.abs(end.x - before.x) + Math.abs(end.y - before.y);
	const run = arrowheadRun(points);
	if (length <= run + 1) return [...points];
	const ratio = run / length;
	return [
		...points.slice(0, -1),
		{ x: end.x + (before.x - end.x) * ratio, y: end.y + (before.y - end.y) * ratio },
		end,
	];
}

/** The length of a route's final run that its arrowhead covers. */
function arrowheadRun(points: readonly RoutePoint[]): number {
	const end = points.at(-1)!;
	const before = points.at(-2)!;
	return Math.abs(end.y - before.y) < 0.01 ? ROUTE_APPROACH : ROUTE_VERTICAL_APPROACH;
}

/** A task id with `%` and `:` escaped, so a dependency's two ids never run together. */
function escapeId(id: string): string {
	return id.replaceAll("%", "%25").replaceAll(":", "%3A");
}
