import {
	type CanvasConnectorElement as ArrowSceneElement,
	type CanvasPoint as ScenePoint,
} from "@sketchi/drawing";
import { type ScreenNavigation } from "../layout/screen-navigations";
import { STROKE } from "./scene-shapes";

export const wireframeScreenNodeId = (screen: string) => `screen:${screen}`;

const wireframeNavigationId = (screen: string, path: string) => `nav:${screen}:${path}`;

export function navigationArrows(navigations: readonly ScreenNavigation[]): ArrowSceneElement[] {
	return navigations.flatMap((navigation): ArrowSceneElement[] => {
		if (!navigation.route) return [];
		const id = wireframeNavigationId(navigation.screen, navigation.path);
		const control = `wf:${navigation.screen}:${navigation.path}`;
		return [
			{
				type: "arrow",
				id,
				edgeId: id,
				sourceNodeId: navigation.control === "link" ? `${control}:hit` : `${control}:box`,
				targetNodeId: wireframeScreenNodeId(navigation.target),
				points: navigation.route as [ScenePoint, ...ScenePoint[]],
				startArrowhead: null,
				endArrowhead: "arrow",
				strokeColor: STROKE,
				strokeWidth: 2,
			},
		];
	});
}
