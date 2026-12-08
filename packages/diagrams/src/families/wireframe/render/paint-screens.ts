import { type CanvasElement as SceneElement } from "@sketchi/drawing";
import { type Box } from "../layout/laid-component";
import {
	type PlacedScreen,
	screenComponents,
	type WireframeLayoutComponent,
} from "../layout/screen-layout";
import { paintComponent } from "./paint-component";
import { REGION, type Scope, SCRIM, shape, WHITE, WIDGET } from "./scene-shapes";

/** A control that opens another screen, before its arrow is routed. */
export interface NavigationSource {
	readonly screen: string;
	readonly path: string;
	readonly target: string;
	/** The shape the arrow binds to: a button's box, or the box behind a link. */
	readonly nodeId: string;
	readonly box: Box;
	/** The containers around it, which its arrow may cross on the way out. */
	readonly ancestors: ReadonlySet<string>;
}

export interface Painted {
	readonly elements: SceneElement[];
	readonly components: WireframeLayoutComponent[];
	readonly navigations: NavigationSource[];
}

export function paintScreen(placed: PlacedScreen, origin: { x: number; y: number }): Painted {
	const { screen } = placed;
	const frameId = `frame:${screen.id}`;
	const elements: SceneElement[] = [];
	const navigations: NavigationSource[] = [];
	const entries = screenComponents(placed, origin);
	let scrimDrawn = false;
	for (const { item, box, groupIds, opacity, overlay, ancestors } of entries) {
		if (overlay && placed.scrim && !scrimDrawn) {
			scrimDrawn = true;
			elements.push({
				...shape(
					`wf:${screen.id}:scrim`,
					"scrim",
					{ x: origin.x, y: origin.y, width: placed.width, height: placed.height },
					REGION,
					{ fill: SCRIM, stroke: SCRIM },
					"Backdrop",
					{ groupIds: [], frameId },
				),
				opacity: 30,
			});
		}
		const scope: Scope = {
			groupIds,
			frameId,
			...(opacity === undefined ? {} : { opacity }),
		};
		const id = `wf:${screen.id}:${item.path}`;
		const { target } = item.component;
		const opens =
			target !== undefined && (item.component.type === "button" || item.component.type === "link");
		// A link has no shape of its own for its arrow to bind to; an invisible box behind its words is one.
		if (opens && item.component.type === "link")
			elements.push({
				...shape(
					`${id}:hit`,
					"link-target",
					box,
					WIDGET,
					{ fill: WHITE, stroke: WHITE },
					item.component.text ?? "Link",
					scope,
				),
				opacity: 0,
			});
		elements.push(...paintComponent(item, box, scope, id));
		if (opens)
			navigations.push({
				screen: screen.id,
				path: item.path,
				target,
				nodeId: item.component.type === "link" ? `${id}:hit` : `${id}:box`,
				box,
				ancestors: new Set(ancestors),
			});
	}
	return { elements, components: entries.map((entry) => entry.readback), navigations };
}
