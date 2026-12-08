export interface RouteBox {
	readonly left: number;
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
}

export interface RoutePoint {
	readonly x: number;
	readonly y: number;
}

/** 0 right, 1 down, 2 left, 3 up. */
export type RouteDirection = 0 | 1 | 2 | 3;

/** A point on a shape's outline and the direction a route leaves (or enters) it by. */
export interface RoutePort extends RoutePoint {
	readonly direction: RouteDirection;
	/** Preference: added to the route's cost when it uses this port. */
	readonly cost: number;
	/** How far a route leaves a source port straight before it may turn: ROUTE_LEAD unless set. */
	readonly lead?: number;
}

export interface RouteObstacle {
	readonly box: RouteBox;
	/** Routes keep this far outside the box; 0 lets them touch its edge. */
	readonly clearance: number;
	/** Clearance beside the box's left and right edges, when wider than above and below. */
	readonly sideClearance?: number;
	/** The route's own source or target: only the straight runs out of and into its ports cross its clearance. */
	readonly own?: boolean;
	/** Blocks only runs along the box's longer side; runs across it pass. */
	readonly parallel?: boolean;
}

export interface RouteSegment {
	readonly from: RoutePoint;
	readonly to: RoutePoint;
}

export interface RouteRequest {
	readonly sources: readonly RoutePort[];
	readonly targets: readonly RoutePort[];
	/** Bars, labels and earlier arrowheads: no run enters them. */
	readonly obstacles: readonly RouteObstacle[];
	/** Heights horizontal runs may use between ports, such as the gutters between rows. */
	readonly lanes: readonly number[];
	/** More, tighter heights, for when the lanes are full. */
	readonly denseLanes: readonly number[];
	/** Earlier routes: never run alongside, and crossed only at a cost. */
	readonly routed: readonly RouteSegment[];
	/**
	 * Runs of earlier routes that share this route's predecessor or successor. They may run
	 * beside it; any other route nearby reads as a doubled line and costs extra.
	 */
	readonly kin?: ReadonlySet<RouteSegment>;
	/**
	 * First runs of earlier routes out of this route's source. Its own first run may lie along
	 * them, so routes out of one predecessor leave it down one trunk and branch off.
	 */
	readonly trunks?: ReadonlySet<RouteSegment>;
	/**
	 * Keep-outs behind the arrowheads of routes out of this route's source, by the first run of the
	 * route each guards: this route's first run may pass one while it carries on along that run,
	 * as their shared trunk.
	 */
	readonly pastTrunk?: ReadonlyMap<RouteObstacle, RouteSegment>;
	/**
	 * Last runs of earlier routes into this route's successor. Its run into a target port may touch
	 * one, so it can join that run and share its entry.
	 */
	readonly joins?: ReadonlySet<RouteSegment>;
	/** Bars whose top and bottom edges runs keep off: running close along one costs extra. */
	readonly edges?: readonly RouteBox[];
	/** Bars whose ends runs keep SIDE_DISTANCE clear of: running closer beside one costs extra. */
	readonly sides?: readonly RouteBox[];
	/** Bars a route may pass beside on its way: it may run SIDE_DISTANCE clear of their ends. */
	readonly besides?: readonly RouteBox[];
	/** The last runs of earlier routes: crossing one, even behind its arrowhead, costs more. */
	readonly lastRuns?: ReadonlySet<RouteSegment>;
	/** Nothing routes above top or below bottom. */
	readonly top: number;
	readonly bottom: number;
	/**
	 * Bounds the wider searches also cover, beyond their reach around the ports, so a
	 * route can go around a long obstacle far from both ends.
	 */
	readonly reach?: { readonly left: number; readonly right: number };
	/**
	 * Search the whole wide window from the start, for the route a nearer search would miss:
	 * one going around what it would otherwise cross.
	 */
	readonly wide?: boolean;
	/** What crossing an earlier route costs in the first searches; CROSSING_COST by default. */
	readonly crossingCost?: number;
	/** How many times more a crossing costs while the route heads left; BACK_CROSSING_FACTOR by default. */
	readonly backCrossingFactor?: number;
	/** Search steps the whole chart may still spend; shared by its routes. */
	readonly budget?: { remaining: number };
	/** The most steps any one search may take: MAX_EXPANSIONS unless set lower. */
	readonly limit?: number;
	/**
	 * Search steps the whole chart may still spend weighing kinks, apart from its routing budget:
	 * a route found with kinks searches again for a cheaper one under kink costs while it lasts.
	 */
	readonly kinkBudget?: { remaining: number };
	/** Where going back starts: each pixel of a run left of it costs extra. */
	readonly behind?: number;
}
