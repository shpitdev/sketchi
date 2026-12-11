import { type CanvasPoint } from "@sketchi/drawing";

export interface GraphAnchor {
	readonly side: "top" | "right" | "bottom" | "left";
	readonly offset: number;
	readonly run?: number;
}

export interface GraphRenderOptions {
	readonly pairedReturns?: boolean;
	readonly pins?: ReadonlyMap<string, CanvasPoint>;
	// Drawn as given: the family leaves room between nodes for the lines.
	readonly placement?: ReadonlyMap<
		string,
		{ readonly x: number; readonly y: number; readonly width: number; readonly height: number }
	>;
	// Keyed `<edgeId>:source` or `<edgeId>:target`.
	readonly anchors?: ReadonlyMap<string, GraphAnchor>;
	readonly endRun?: number;
	readonly besideShared?: number;
}
