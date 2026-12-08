/** Choices behind one candidate placement; the renderer routes a few and keeps the best. */
export interface ClassPlacementOptions {
	/** Width over height to aim for; 1.6 when omitted. */
	readonly aspect?: number;
	/** Cost of a relationship between two rows instead of side by side in one. */
	readonly between?: number;
	/** Cost of a composition or aggregation whose whole stands below its part; none when omitted. */
	readonly wholeBelow?: number;
	/**
	 * Also move each superclass together with every class under it, so a whole
	 * hierarchy can step a row down beside another instead of sharing its rows.
	 */
	readonly hierarchies?: boolean;
	/**
	 * Keep the wider room that leaves each label clearly its own line's: between
	 * neighboring ports, every box growing to hold it on each of its sides, and
	 * between an end and a corridor passing beside it.
	 */
	readonly labelRoom?: boolean;
}
