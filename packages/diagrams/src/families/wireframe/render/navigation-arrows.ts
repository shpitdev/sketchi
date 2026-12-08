import {
	canvasFrameNameBox,
	estimateTextWidth,
	type CanvasConnectorElement as ArrowSceneElement,
	type CanvasFrameElement as FrameSceneElement,
	type CanvasPoint as ScenePoint,
	type CanvasTextElement as TextSceneElement,
} from "@sketchi/drawing";
import { routeNavigations, type NavigationBox } from "../layout/navigation-routes";
import { textHeight } from "../layout/text-metrics";
import { type NavigationSource, type Painted } from "./paint-screens";
import { STROKE } from "./scene-shapes";

/** The node id a screen's frame binds the arrows of the controls that open it with. */
export const wireframeScreenNodeId = (screen: string) => `screen:${screen}`;

/** The id of the arrow from the control at `path` on `screen`. */
export const wireframeNavigationId = (screen: string, path: string) => `nav:${screen}:${path}`;

/** The box a text element is stored with, centered on its point. */
function textBox(text: TextSceneElement): NavigationBox {
	const width = Math.max(
		1,
		Math.min(text.maxWidth ?? 160, Math.ceil(estimateTextWidth(text.text, text.fontSize))),
	);
	const height = textHeight(text.text.split("\n").length, text.fontSize);
	return { x: text.x - width / 2, y: text.y - height / 2, width, height };
}

/**
 * One arrow per control that opens a screen, from its side to the screen's
 * frame, clear of every other screen and name and of everything on its own
 * screen but the containers around it. A control no route reaches draws none.
 */
export function navigationArrows(
	navigations: readonly NavigationSource[],
	frames: readonly FrameSceneElement[],
	painted: readonly Painted[],
): ArrowSceneElement[] {
	if (navigations.length === 0) return [];
	const frameOf = new Map(frames.map((frame) => [frame.id, frame]));
	const nameBoxes = frames.map((frame) => canvasFrameNameBox(frame));
	const all = [...frames, ...nameBoxes];
	const area = {
		x: Math.min(...all.map((box) => box.x)) - 64,
		y: Math.min(...all.map((box) => box.y)) - 64,
		width:
			Math.max(...all.map((box) => box.x + box.width)) - Math.min(...all.map((box) => box.x)) + 128,
		height:
			Math.max(...all.map((box) => box.y + box.height)) -
			Math.min(...all.map((box) => box.y)) +
			128,
	};
	const screens = new Map(painted.map((screen, index) => [frames[index]!.id, screen]));
	const requests = navigations.map((navigation) => {
		const source = frameOf.get(`frame:${navigation.screen}`)!;
		const target = frameOf.get(`frame:${navigation.target}`)!;
		const own = screens.get(source.id)!;
		const prefix = `wf:${navigation.screen}:${navigation.path}:`;
		// A control on a modal runs over what the modal's backdrop dims.
		const overlay =
			own.components.find((component) => component.path === navigation.path)?.overlay === true;
		const scrim = own.elements.findIndex(
			(element) => element.type === "node" && element.kind === "wireframe:scrim",
		);
		return {
			source: navigation.box,
			target,
			obstacles: [
				...frames.filter((frame) => frame !== source && frame !== target),
				...nameBoxes,
				...own.components
					.filter(
						(component) =>
							component.path !== navigation.path &&
							!navigation.ancestors.has(component.path) &&
							!component.path.startsWith(`${navigation.path}.`) &&
							(!overlay || component.overlay),
					)
					.map((component) => component.box),
				...own.elements.flatMap((element, at) =>
					element.type === "text" &&
					!element.id.startsWith(prefix) &&
					!element.containerId &&
					(!overlay || at > scrim)
						? [textBox(element)]
						: [],
				),
			],
		};
	});
	const routes = routeNavigations(requests, area);
	return navigations.flatMap((navigation, index): ArrowSceneElement[] => {
		const points = routes[index];
		if (!points || points.length < 2) return [];
		const id = wireframeNavigationId(navigation.screen, navigation.path);
		return [
			{
				type: "arrow",
				id,
				edgeId: id,
				sourceNodeId: navigation.nodeId,
				targetNodeId: wireframeScreenNodeId(navigation.target),
				points: points as [ScenePoint, ...ScenePoint[]],
				startArrowhead: null,
				endArrowhead: "arrow",
				strokeColor: STROKE,
				strokeWidth: 2,
			},
		];
	});
}
