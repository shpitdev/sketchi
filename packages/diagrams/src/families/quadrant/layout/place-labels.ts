import { type CanvasPoint as ScenePoint } from "@sketchi/drawing";
import { type Measured } from "../../measure-text";
import { type QuadrantDiagram, type QuadrantKey } from "../document";
import { clumpColumns } from "./clump-columns";
import {
	assignMostConstrained,
	besideDot,
	labelSpot,
	leaderTo,
	listSpots,
	open,
	placeAnywhere,
	quadrantBoxes,
	quadrantDotClumps,
	repairBlocked,
	spotsConflict,
	startSearch,
	type LabelSearch,
	type LabelSpot,
	type PlanOptions,
	type QuadrantBox,
} from "./label-search";
import { placeName } from "./place-names";
import { LABEL_FONT } from "./text-metrics";

/** Dots this close, rim to rim, form a cluster whose labels a long search stacks in columns. */
const CLUSTER_GAP = 40;

/** A clump this large labels every dot on a leader. */
const CLUMP_LEADERS = 4;

interface PlacedLabel {
	readonly text: Measured;
	readonly box: QuadrantBox;
	/** From the dot's rim to the label, when the label sits away from its dot. */
	readonly leader?: readonly [ScenePoint, ScenePoint];
}

export interface QuadrantPlan {
	readonly size: number;
	readonly names: Record<QuadrantKey, { readonly text: Measured; readonly box: QuadrantBox }>;
	readonly labels: readonly PlacedLabel[];
	readonly labelFont: number;
	readonly leaders: number;
	/** Labels no position could hold clear; drawn beside their dot anyway. */
	readonly blocked: number;
	readonly blockedPoints: readonly number[];
	/** Leaders that pass over another clump's dot. */
	readonly overDots: number;
	/** Points in clumps large enough to label on leaders, which a larger plot rarely spreads. */
	readonly clumped: number;
	/** Names no position could keep clear of every dot. */
	readonly covered: number;
}

export function planLayout(
	diagram: QuadrantDiagram,
	size: number,
	{
		crowded = new Set(),
		relaxed = false,
		labelFont = LABEL_FONT,
		thorough = false,
		work = { spent: 0, limit: Number.POSITIVE_INFINITY },
	}: PlanOptions = {},
): QuadrantPlan {
	const search = startSearch(diagram, size, { crowded, relaxed, labelFont, thorough, work });
	const columns = placeClumpColumns(search);
	const { names, covered } = placeNames(search, columns);
	listSpots(search, columns);
	assignMostConstrained(search);
	repairBlocked(search);
	// Searching longer, a label still blocked takes the nearest clear spot anywhere in the plot.
	if (thorough) placeAnywhere(search);
	return finishPlan(search, names, covered, labelFont);
}

// A clump of dots a reader cannot tell apart labels them first, in a tidy column on each
// side (or one side) of the clump, in the dots' top-to-bottom order, on leaders; the
// quadrant names then find room clear of those columns.
function placeClumpColumns(search: LabelSearch): Map<number, LabelSpot> {
	const columns = new Map<number, LabelSpot>();
	// Searching longer, a looser cluster stacks its labels in columns too.
	const columnGroups = new Map<number, number[]>();
	(search.thorough ? quadrantDotClumps(search.centers, CLUSTER_GAP) : search.clumps).forEach(
		(clump, index) => columnGroups.set(clump, [...(columnGroups.get(clump) ?? []), index]),
	);
	for (const group of columnGroups.values()) {
		if (group.length < CLUMP_LEADERS) continue;
		const column = clumpColumns(
			group,
			search.centers,
			search.dots,
			search.texts,
			search.room,
			(box) => open(search, box),
			(index, end) => leaderTo(search, index, end),
			[...columns.values()],
			search.relaxed,
		);
		for (const [index, spot] of column ?? []) {
			columns.set(index, spot);
			search.assigned[index] = spot;
		}
	}
	return columns;
}

function placeNames(
	search: LabelSearch,
	columns: Map<number, LabelSpot>,
): { readonly names: QuadrantPlan["names"]; readonly covered: number } {
	const quadrants = quadrantBoxes(search.size);
	let covered = 0;
	const names = Object.fromEntries(
		(Object.keys(quadrants) as QuadrantKey[]).map((key) => {
			const placed = placeName(
				search.diagram.quadrants[key],
				key,
				quadrants[key],
				search.dots,
				search.crowded,
				[...columns.values()],
			);
			if (!placed.clear) covered += 1;
			return [key, { text: placed.text, box: placed.box }];
		}),
	) as QuadrantPlan["names"];
	search.nameBoxes = Object.values(names).map((name) => name.box);
	// A name with no room clear of a clump's column keeps its spot; that column's labels find others.
	for (const [index, spot] of columns)
		if (search.nameBoxes.some((name) => spotsConflict(spot, labelSpot(name, 0)))) {
			columns.delete(index);
			search.assigned[index] = undefined;
		}
	return { names, covered };
}

function finishPlan(
	search: LabelSearch,
	names: QuadrantPlan["names"],
	covered: number,
	labelFont: number,
): QuadrantPlan {
	const { assigned, centers, texts } = search;
	const members = new Map<number, number[]>();
	search.clumps.forEach((clump, index) =>
		members.set(clump, [...(members.get(clump) ?? []), index]),
	);
	const blockedPoints = assigned.flatMap((spot, index) => (spot ? [] : [index]));
	const labels = assigned.map((spot, index): PlacedLabel => {
		const text = texts[index]!;
		if (!spot) return { text, box: besideDot(centers[index]!, text)[0]! };
		return spot.leader ? { text, box: spot.box, leader: spot.leader } : { text, box: spot.box };
	});
	return {
		size: search.size,
		names,
		labels,
		labelFont,
		leaders: labels.filter((label) => label.leader).length,
		blocked: blockedPoints.length,
		blockedPoints,
		overDots: assigned.filter((spot) => spot && spot.over > 0).length,
		clumped: [...members.values()]
			.filter((group) => group.length >= CLUMP_LEADERS)
			.reduce((sum, group) => sum + group.length, 0),
		covered,
	};
}
