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

export interface RoutePort extends RoutePoint {
	readonly direction: RouteDirection;
	readonly cost: number;
	readonly lead?: number;
}

export interface RouteObstacle {
	readonly box: RouteBox;
	/** Routes keep this far outside the box; 0 lets them touch its edge. */
	readonly clearance: number;
	readonly sideClearance?: number;
	readonly own?: boolean;
	readonly parallel?: boolean;
}

export interface RouteSegment {
	readonly from: RoutePoint;
	readonly to: RoutePoint;
}

export interface RouteRequest {
	readonly sources: readonly RoutePort[];
	readonly targets: readonly RoutePort[];
	readonly obstacles: readonly RouteObstacle[];
	readonly lanes: readonly number[];
	readonly denseLanes: readonly number[];
	readonly routed: readonly RouteSegment[];
	readonly kin?: ReadonlySet<RouteSegment>;
	readonly trunks?: ReadonlySet<RouteSegment>;
	readonly pastTrunk?: ReadonlyMap<RouteObstacle, RouteSegment>;
	readonly joins?: ReadonlySet<RouteSegment>;
	readonly edges?: readonly RouteBox[];
	readonly sides?: readonly RouteBox[];
	readonly besides?: readonly RouteBox[];
	readonly lastRuns?: ReadonlySet<RouteSegment>;
	readonly top: number;
	readonly bottom: number;
	readonly reach?: { readonly left: number; readonly right: number };
	readonly wide?: boolean;
	readonly crossingCost?: number;
	readonly backCrossingFactor?: number;
	readonly budget?: { remaining: number };
	readonly limit?: number;
	readonly kinkBudget?: { remaining: number };
	readonly behind?: number;
}
