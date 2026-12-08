import { type GraphEdge, type GraphInput, type GraphGroup } from "./graph-input";
import {
	type CanvasShapeElement as NodeSceneElement,
	type AxisAlignedSegment,
	type CanvasNodeIcon,
	type CanvasPoint as ScenePoint,
	arrowheadsNear,
	candidateRouteQuality,
	candidateTouches,
	type CanvasConnectorElement as ArrowSceneElement,
} from "@sketchi/drawing";

export type ConnectionEdge = "top" | "right" | "bottom" | "left";

export interface LayoutEdge extends GraphEdge {
	readonly labelSize: { readonly width: number; readonly height: number };
	readonly branchLabelSize?: { readonly width: number; readonly height: number };
}

export interface RoutedEdge {
	edge: LayoutEdge;
	index: number;
	lane?: { readonly at: number; readonly vertical: boolean };
	skipLane?: {
		readonly at: number;
		readonly vertical: boolean;
		readonly leave: number;
		readonly enter: number;
	};
	/**
	 * One line of a paired transition and its return: -1 runs on the low side of
	 * the pair (left or above) and +1 on the high side, its label beside it there.
	 */
	pair?: -1 | 1;
	/** The side of its line a label sits on, when not the default: -1 left or above, +1 right or below. */
	labelSide?: -1 | 1;
	pinned?: { source?: number; target?: number };
	endRun?: number;
	besideShared?: number;
	runs?: { source?: number; target?: number };
	source: NodeSceneElement;
	sourceEdge: ConnectionEdge;
	target: NodeSceneElement;
	targetEdge: ConnectionEdge;
}

export interface RouteSegment extends AxisAlignedSegment {
	arrowId: string;
	startBindingId: string;
	endBindingId: string;
	from: number;
	to: number;
}

export interface LabelMetrics {
	readonly height: number;
	readonly text: string;
	readonly textHeight: number;
	readonly textWidth: number;
	readonly width: number;
}

export interface DescriptionMetrics {
	readonly text: string;
	readonly lines: number;
	readonly width: number;
	readonly height: number;
}

export interface Box {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

export interface GroupFrame {
	readonly box: Box;
	readonly elementId: string;
	readonly icon?: CanvasNodeIcon;
	readonly id: string;
	readonly kind?: string;
	readonly label: string;
	readonly labelBox: Box;
	readonly logoBox?: Box;
}

export interface GroupLayout {
	readonly across: ReadonlySet<string>;
	readonly composites: ReadonlySet<string>;
	/** Groups outermost first, so each draws over the zone around it. */
	readonly frames: readonly GroupFrame[];
	readonly groupOf: ReadonlyMap<string, string>;
	readonly parentOf: ReadonlyMap<string, string>;
	readonly zoned: boolean;
}

export interface RankMetric {
	readonly breadth: number;
	readonly depth: number;
	readonly rank: number;
	readonly shapes: readonly NodeSceneElement[];
}

export interface Wrap {
	readonly bandOf: ReadonlyMap<string, number>;
	readonly continuations: ReadonlySet<string>;
	readonly leaveForward?: ReadonlySet<string>;
	readonly lineBreaks?: boolean;
	readonly under?: boolean;
	readonly rise?: boolean;
	readonly skips?: boolean;
}

/**
 * Whole-layout choices, each kept only if it routes no worse than the layout
 * without it. With all of them off, the layout is the polished router's alone.
 */
export interface Arrangement {
	readonly crossingRepair: boolean;
	readonly groupsAcross?: boolean;
	readonly reorder: boolean;
	readonly skipLanes?: boolean;
	readonly nestAround?: boolean;
	readonly throughBlocks?: boolean;
	readonly avoidCrossings?: boolean;
	/**
	 * Route each edge clear of other lines' arrowheads before anything but a node
	 * or an overlap: a line through a head reads as pointing into its target.
	 */
	readonly clearHeads?: boolean;
	/**
	 * Route each edge so it bends and ends clear of other lines, and other lines'
	 * bends and ends clear of it, before anything but a node or an overlap: two
	 * lines that meet anywhere but a clean crossing read as one line that forks.
	 */
	readonly clearTouches?: boolean;
	/**
	 * Neighbors in a rank whose facing sides both send or take a line keep, past
	 * both stubs, room for a lane each (FACING_LANES): two lines turning into one
	 * narrow gap between neighbors, as branches converging on shared targets
	 * from neighboring decisions do, otherwise turn on or beside each other.
	 */
	readonly spreadFacing?: boolean;
	readonly separateRoles?: boolean;
	readonly throughHandoffs?: boolean;
	readonly laneBreadth?: number;
	readonly unpairedReturns?: ReadonlySet<string>;
	readonly sides?: SideOverrides;
	readonly compactGaps?: ReadonlyMap<number, number>;
	readonly widenGaps?: ReadonlyMap<number, number>;
	readonly aroundRanks?: boolean;
	readonly zoneSlack?: ReadonlyMap<string, number>;
	readonly wrap: Wrap;
	readonly zoneWraps?: ReadonlyMap<string, Wrap>;
}

export type SideOverrides = ReadonlyMap<
	string,
	{ readonly sourceEdge?: ConnectionEdge; readonly targetEdge?: ConnectionEdge }
>;

export type LayoutDirection = GraphInput["layout"]["direction"];

export interface ZoneWrapOptions {
	readonly bands: number;
	readonly sizes: ReadonlyMap<string, { width: number; height: number }>;
	readonly weights: ReadonlyMap<string, number>;
	readonly skips: boolean;
	readonly firstBand?: ReadonlySet<string>;
}

export interface PositionedLayout {
	readonly groups?: GroupLayout;
	readonly lanes?: LaneLayout;
	readonly nodes: NodeSceneElement[];
	readonly skipLaneAt?: ReadonlyMap<string, number>;
}

export interface GroupBlock {
	readonly content: Box;
	readonly group: GraphGroup;
	readonly height: number;
	readonly nodes: readonly NodeSceneElement[];
	readonly padding: {
		readonly top: number;
		readonly right: number;
		readonly bottom: number;
		readonly left: number;
	};
	readonly width: number;
}

export interface PlacedUnit {
	frame?: Box;
	nested?: Map<string, Box>;
	nodes: NodeSceneElement[];
}

export interface LaneFrame {
	readonly box: Box;
	readonly elementId: string;
	readonly header: Box;
	readonly id: string;
	readonly label: string;
	readonly pool: number;
	readonly text: string;
}

export interface LaneLayout {
	readonly continuations: ReadonlySet<string>;
	readonly frames: readonly LaneFrame[];
	readonly laneOf: ReadonlyMap<string, string>;
	readonly pool: Box;
	readonly pools: readonly Box[];
	readonly vertical: boolean;
}

export interface PortSlot {
	readonly endpoint: "source" | "target";
	readonly key: string;
	readonly route: RoutedEdge;
}

export interface PortPreference {
	readonly desired: number;
	readonly high: number;
	readonly low: number;
	/** Straight anchors and pinned vertices (2) win over L-route bounds (1). */
	readonly priority: number;
	/** For an L-shaped route: travel direction along the side times its distance ahead. */
	readonly lane?: number;
}

/**
 * In zones, how near a line may run alongside a node it neither leaves nor
 * enters: the reader's corridor gap, along more than a corner's length, so the
 * line never reads as touching the node where it squeezes past it inside a
 * zone. Outside zones only NODE_CLEARANCE holds.
 */
export interface Alongside {
	readonly gap: number;
	readonly run: number;
}

export interface TouchGrid {
	readonly gap: number;
	readonly step: (from: ScenePoint, to: ScenePoint, arrowId: string) => number;
	readonly turn: (point: ScenePoint, arrowId: string) => number;
}

export interface RouteOptions {
	readonly readerScale?: number;
	readonly guided: boolean;
	readonly bandOf?: ReadonlyMap<string, number>;
	readonly groups?: GroupLayout;
	readonly lanes?: LaneLayout;
	readonly avoidCrossings?: boolean;
	readonly clearHeads?: boolean;
	readonly clearTouches?: boolean;
	readonly midway?: boolean;
}

export interface RoutedSoFar {
	readonly crossings?: CrossingLookup;
	readonly heads?: ReturnType<typeof arrowheadsNear>;
	readonly outlines: readonly RouteSegment[];
	readonly quality?: ReturnType<typeof candidateRouteQuality>;
	readonly segments: readonly RouteSegment[];
	readonly touches?: ReturnType<typeof candidateTouches>;
	readonly touchGrid?: TouchGrid;
}

export interface CrossingRun {
	readonly arrowId: string;
	readonly at: number;
	readonly max: number;
	readonly min: number;
}

export interface CrossingLookup {
	/**
	 * Lines of other arrows that one axis-aligned step crosses. A line exactly at
	 * the step's higher end counts and one at its lower end does not, so a path
	 * of steps counts each line it passes once, whichever way it walks.
	 */
	readonly step: (
		orientation: AxisAlignedSegment["orientation"],
		at: number,
		from: number,
		to: number,
		arrowId: string,
	) => number;
	readonly route: (points: readonly ScenePoint[], arrowId: string) => number;
}

export interface LabelBox {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

export interface LabelShortfall {
	readonly box: LabelBox;
	readonly own: number;
	readonly index: number;
	readonly shortfall: number;
}

export interface RoutingPolish {
	readonly ports: boolean;
	readonly reader: boolean;
	readonly sides: boolean;
	readonly repair: boolean;
}

export interface DiagramLayout {
	byApproach?: PortOrder;
	edgeArrows: ArrowSceneElement[];
	groups?: GroupLayout;
	lanes?: LaneLayout;
	nodeShapes: NodeSceneElement[];
	polish?: RoutingPolish;
	portOffsets?: ReadonlyMap<string, number>;
	routeOptions?: RouteOptions;
	routedEdges: RoutedEdge[];
}

export type PortOrder = boolean | "nested";

export interface SettledLayout {
	readonly arrangement: Arrangement;
	readonly defects: readonly [number, number];
	readonly layout: DiagramLayout;
}

export type SideMove = Map<string, { sourceEdge?: ConnectionEdge; targetEdge?: ConnectionEdge }>;

export interface CompletedLayout {
	readonly layout: DiagramLayout;
	readonly settled: SettledLayout;
}
