import { formatGanttDay } from "../document";
import {
	BOTTOM_AXIS_ROWS,
	HEADER_ROW_HEIGHT,
	TODAY_ROW_HEIGHT,
	xOf,
	type Box,
	type Chart,
} from "./chart-plan";
import { TODAY_CLEARANCE } from "./dependency-routes/open-entries";
import { placeAxis } from "./place-axis";
import { lineBreaks, roundPoint, type ChartPlacer, type PlacedLine } from "./placed-items";

/**
 * A chart with more elements than this, counting every rule piece a label breaks,
 * reads as crowded, so it thins its rules: the repeated bottom axis, then
 * gridlines inside bands. A readability rule, well under the canvas's limit.
 */
const RULED_ELEMENT_BUDGET = 600;

/** Which rules a chart draws: gridlines at these days, rules between rows, and the bottom axis. */
interface RulePlan {
	readonly grid: readonly number[];
	readonly bottom: boolean;
	readonly rowRules: boolean;
}

function verticalRule(
	id: string,
	role: PlacedLine["role"],
	x: number,
	top: number,
	bottom: number,
): PlacedLine {
	return {
		kind: "line",
		id,
		role,
		points: [roundPoint({ x, y: top }), roundPoint({ x, y: bottom })],
	};
}

function rulesFor(
	chart: Chart,
	plan: RulePlan,
	bandEdges: ReadonlySet<number>,
	headerTop: number,
): PlacedLine[] {
	const { rows, rowsTop, rowsBottom, columnLeft, plotWidth, todayX } = chart;
	const gridTop = rowsTop - HEADER_ROW_HEIGHT;
	const gridBottom = plan.bottom ? rowsBottom + HEADER_ROW_HEIGHT : rowsBottom;
	return [
		// Rules between rows, from the table across the plot, so each name reads against its bar.
		...(plan.rowRules
			? [...rows.slice(1).map((row) => row.top), rowsBottom].map((y, index): PlacedLine => ({
					kind: "line",
					id: `gantt:row-rule:${index}`,
					role: "row-rule",
					points: [roundPoint({ x: columnLeft, y }), roundPoint({ x: plotWidth, y })],
				}))
			: []),
		...plan.grid.map((day) =>
			verticalRule(
				`gantt:grid:${formatGanttDay(day)}`,
				bandEdges.has(day) ? "band-grid" : "grid",
				xOf(chart, day),
				gridTop,
				gridBottom,
			),
		),
		...(todayX === undefined
			? []
			: [verticalRule("gantt:today", "today", todayX, headerTop + TODAY_ROW_HEIGHT, gridBottom)]),
	];
}

function isTodayRule(line: PlacedLine): boolean {
	return line.role === "today";
}

/** What Today breaks around: every text, and every bar and diamond too when `aroundMarks`. */
function todayMasks(placer: ChartPlacer, markMasks: readonly Box[], aroundMarks: boolean): Box[] {
	return aroundMarks ? [...placer.textBoxes, ...markMasks] : placer.textBoxes;
}

/*
 * Rules break around every label they pass behind, and a chart past
 * RULED_ELEMENT_BUDGET elements reads as crowded. Take the richest plan within it: every
 * tick's gridline and the bottom axis on a tall chart; then fewer.
 */
export function placeRules(
	placer: ChartPlacer,
	chart: Chart,
	markBoxes: ReadonlyMap<string, Box>,
	headerTop: number,
	bottomAxisCount: number,
): void {
	const { axis } = chart;
	const bandEdges = new Set([axis.start, axis.end, ...axis.bands.map((band) => band.start)]);
	const tickDays = [...axis.cells.map((cell) => cell.start), axis.end];
	const wantsBottom = chart.taskRows >= BOTTOM_AXIS_ROWS;
	const plans: RulePlan[] = [true, false].flatMap((rowRules) =>
		[
			{ grid: tickDays, bottom: wantsBottom },
			{ grid: tickDays, bottom: false },
			{ grid: tickDays.filter((day) => bandEdges.has(day)), bottom: wantsBottom },
			{ grid: tickDays.filter((day) => bandEdges.has(day)), bottom: false },
			{ grid: [axis.start, axis.end], bottom: false },
		].map((plan) => ({ ...plan, rowRules })),
	);
	// Today breaks around every bar and diamond too, unless that alone would overflow the scene.
	const markMasks = [...markBoxes.values()].map((box) => ({
		left: box.left - TODAY_CLEARANCE,
		right: box.right + TODAY_CLEARANCE,
		top: box.top - 1,
		bottom: box.bottom + 1,
	}));
	const [plan, todayAroundMarks] = [true, false]
		.flatMap((aroundMarks) => plans.map((candidate) => [candidate, aroundMarks] as const))
		.find(([candidate, aroundMarks]) => {
			const rules = rulesFor(chart, candidate, bandEdges, headerTop);
			const pieces = new Map([
				...lineBreaks(rules, placer.textBoxes, (line) => !isTodayRule(line)),
				...lineBreaks(rules, todayMasks(placer, markMasks, aroundMarks), isTodayRule),
			]);
			const count = rules.reduce((sum, rule) => sum + (pieces.get(rule.id)?.length ?? 1), 0);
			return (
				placer.items.length + count + (candidate.bottom ? bottomAxisCount : 0) <=
				RULED_ELEMENT_BUDGET
			);
		}) ?? [plans.at(-1)!, false];
	if (plan.bottom) placeAxis(placer, chart, "bottom");
	placer.items.push(...rulesFor(chart, plan, bandEdges, headerTop));

	placer.breakRules((line) => !isTodayRule(line));
	// Today passes behind every bar and diamond as well as every text, so it never meets a label.
	placer.breakRules(isTodayRule, todayMasks(placer, markMasks, todayAroundMarks));
}
