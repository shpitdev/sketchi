import { type GraphLayout } from "../topology";
import { type Arrangement, type PositionedLayout } from "../layout-types";
import { laned, positionLanedNodes } from "../lane-positions";
import { PLAIN_ARRANGEMENT } from "../plain-arrangement";
import { positionGroupedNodes } from "./grouped-positions";
import { positionPlainNodes } from "./plain-positions";

export function positionLayout(
	layoutGraph: GraphLayout,
	minimumSizes: ReadonlyMap<string, { width: number; height: number }> = new Map(),
	stubReach: ReadonlyMap<string, number> = new Map(),
	arrangement: Arrangement = PLAIN_ARRANGEMENT,
	slack: ReadonlyMap<string, number> = new Map(),
): PositionedLayout {
	const diagram = layoutGraph.input;
	if (laned(diagram)) return positionLanedNodes(layoutGraph, minimumSizes, stubReach, arrangement);
	const structure = layoutGraph.groups;
	return structure
		? positionGroupedNodes(
				diagram,
				structure,
				minimumSizes,
				stubReach,
				{ ...arrangement, skipLanes: false },
				slack,
			)
		: positionPlainNodes(layoutGraph, minimumSizes, stubReach, arrangement);
}
