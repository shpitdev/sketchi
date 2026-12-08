import { type CanvasElement as SceneElement } from "@sketchi/drawing";
import { type PlacedScreen, type ScreenComponent } from "../layout/screen-layout";
import { paintComponent } from "./paint-component";
import { REGION, type Scope, SCRIM, shape, WHITE, WIDGET } from "./scene-shapes";

export function paintScreen(
	placed: PlacedScreen,
	origin: { x: number; y: number },
	entries: readonly ScreenComponent[],
): SceneElement[] {
	const { screen } = placed;
	const frameId = `frame:${screen.id}`;
	const elements: SceneElement[] = [];
	let scrimDrawn = false;
	for (const { item, box, texts, groupIds, opacity, overlay } of entries) {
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
		// A link has no shape of its own for its arrow to bind to; an invisible box behind its words is one.
		if (item.component.type === "link" && item.component.target !== undefined)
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
		elements.push(...paintComponent(item, box, texts, scope, id));
	}
	return elements;
}
