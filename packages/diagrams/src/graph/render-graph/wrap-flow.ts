import { type DiagramLayout, type Wrap } from "../layout-types";
import { contendedContinuations } from "../layout-attempt";
import { planWrap, WRAP_EXTREME_ASPECT } from "../node-positions/wrap-plans";
import { NO_WRAP } from "../plain-arrangement";
import { laned, planLaneWrap } from "../lane-positions";
import { type LayoutSearch, consider, lengthOf, routed } from "./layout-search";

export function wrapFlow(search: LayoutSearch): boolean {
	const diagram = search.layoutGraph.input;
	const { arranged, orthogonal, repairable } = search;

	const { aspect, balance, tooLong } = lengthOf(search, search.best.layout);
	// Lanes wrap into pools only past the extreme aspect: a pool split apart reads
	// worse than one long pool.
	const wrap =
		arranged && orthogonal && tooLong
			? laned(diagram)
				? aspect >= WRAP_EXTREME_ASPECT
					? planLaneWrap(search.layoutGraph)
					: NO_WRAP
				: !search.layoutGraph.ranks
					? NO_WRAP
					: planWrap(
							search.layoutGraph.ranks,
							diagram.layout,
							search.best.arrangement.reorder,
							balance,
						)
			: NO_WRAP;
	const considerWrap = (next: Wrap, cleanerOnly = false) => {
		let tried: DiagramLayout | undefined;
		for (const crossingRepair of repairable && !search.best.arrangement.crossingRepair
			? [true, false]
			: [search.best.arrangement.crossingRepair]) {
			if (next.continuations.size === 0 || search.best.arrangement.wrap === next) break;
			tried = consider(
				search,
				{ ...search.best.arrangement, crossingRepair, wrap: next },
				false,
				cleanerOnly,
				!cleanerOnly,
			);
		}
		return tried;
	};
	const tried = considerWrap(wrap);
	// Where continuations through the gap between bands route worse, or still
	// cross a line or draw a reader finding, those whose source a line reaches
	// from the gap may leave forward, around the end of their band, and failing
	// that all may run around the ends of the bands like line breaks. In place of
	// a kept gap route, either must route no worse and draw strictly fewer
	// crossings or reader findings.
	if (tried && !laned(diagram)) {
		const gap = search.best.arrangement.wrap === wrap;
		if (!gap || routed(search.best.layout, false).some((count) => count > 0)) {
			const leaveForward = contendedContinuations(tried, wrap, diagram.layout.direction);
			if (leaveForward.size > 0) considerWrap({ ...wrap, leaveForward }, gap);
			if (
				search.best.arrangement.wrap === wrap ||
				search.best.arrangement.wrap.continuations.size === 0
			)
				considerWrap({ ...wrap, lineBreaks: true }, gap);
		}
	}
	// The next phase deliberately uses this pre-wrap length, just as the original search did.
	return tooLong;
}

export function layGroupsAcrossFlow(search: LayoutSearch, tooLong: boolean): void {
	const { arranged, orthogonal, repairable } = search;
	// A long flow of groups first lays each group's members across the flow, when
	// that routes no worse. Zones never do: across the flow, a zone's members
	// would contradict the direction the diagram states.
	const structure = search.layoutGraph.groups;
	const groupsAcross =
		arranged && orthogonal && tooLong && structure !== undefined && !structure.zoned;
	for (const crossingRepair of repairable && !search.best.arrangement.crossingRepair
		? [true, false]
		: [search.best.arrangement.crossingRepair]) {
		if (!groupsAcross || search.best.arrangement.groupsAcross) break;
		consider(search, { ...search.best.arrangement, crossingRepair, groupsAcross: true }, false);
	}
}
