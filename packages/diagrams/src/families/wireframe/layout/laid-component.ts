import { type WireframeComponent } from "../document/wireframe-schemas";
import { type TextAlign } from "./layout-context";
import { type Wrapped } from "./text-metrics";

export interface Box {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

/** How a container arranges its children, for the spacing invariant. */
export interface WireframeFlow {
	readonly axis: "column" | "row" | "grid";
	readonly gap: number;
	/** The free space of a row spread between its children, so gaps vary. */
	readonly spread: boolean;
}

/** A component placed: its box, relative to its parent until the screen is placed. */
export interface Laid {
	readonly component: WireframeComponent;
	readonly path: string;
	width: number;
	height: number;
	x: number;
	y: number;
	readonly children: Laid[];
	readonly flow?: WireframeFlow;
	/** A card or section fills the height of its row or grid line. */
	readonly stretch: boolean;
	/** Children placed over the rest: a screen's modals. */
	readonly overlay?: boolean;
	/** The height a titled container's title takes, so titles side by side can share one. */
	readonly titleHeight?: number;
	readonly look: WireframeLook;
}

export interface PlacedItem {
	readonly box: Box;
	readonly text: Wrapped;
	readonly item: string;
}

export type WireframeLook =
	| {
			readonly kind: "heading";
			readonly text: Wrapped;
			readonly size: number;
			readonly align: TextAlign;
	  }
	| { readonly kind: "text"; readonly text: Wrapped; readonly align: TextAlign }
	| { readonly kind: "text-lines"; readonly lines: number; readonly align: TextAlign }
	| { readonly kind: "link"; readonly text: Wrapped; readonly align: TextAlign }
	| { readonly kind: "badge"; readonly text: Wrapped }
	| { readonly kind: "button"; readonly text: string }
	| {
			readonly kind: "field";
			readonly label: Wrapped | undefined;
			readonly text: Wrapped | undefined;
			readonly inside: string | undefined;
			readonly top: number;
			readonly boxHeight: number;
	  }
	| { readonly kind: "choice"; readonly text: Wrapped }
	| { readonly kind: "toggle"; readonly text: Wrapped }
	| {
			readonly kind: "tabs" | "nav";
			readonly placed: readonly PlacedItem[];
			readonly bottoms: readonly number[];
			readonly used: number;
			readonly centered: boolean;
	  }
	| { readonly kind: "breadcrumbs"; readonly text: Wrapped }
	| { readonly kind: "avatar"; readonly size: number }
	| { readonly kind: "icon"; readonly hit: number; readonly text: Wrapped | undefined }
	| { readonly kind: "image"; readonly label: Wrapped | undefined }
	| {
			readonly kind: "chart";
			readonly label: Wrapped | undefined;
			readonly head: number;
			readonly plotHeight: number;
	  }
	| {
			readonly kind: "column-table";
			readonly headers: readonly string[];
			readonly columns: readonly number[];
			readonly texts: readonly Wrapped[];
			readonly headHeight: number;
			readonly rows: number;
			readonly rowHeight: number;
	  }
	| {
			readonly kind: "record-table";
			readonly headers: readonly string[];
			readonly texts: readonly Wrapped[];
			readonly headerWidth: number;
			readonly fieldHeights: readonly number[];
			readonly recordHeight: number;
			readonly rows: number;
	  }
	| { readonly kind: "list"; readonly texts: readonly Wrapped[] }
	| { readonly kind: "divider" }
	| {
			readonly kind: "container";
			readonly title: Wrapped | undefined;
			readonly titleSize: number;
			readonly pad: { readonly x: number; readonly y: number };
			readonly contentWidth: number;
			readonly close: Wrapped | undefined;
			readonly textAlign: TextAlign;
	  };

export function leaf(
	component: WireframeComponent,
	path: string,
	width: number,
	height: number,
	look: WireframeLook,
): Laid {
	return { component, path, width, height, x: 0, y: 0, children: [], stretch: false, look };
}
