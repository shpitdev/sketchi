import { type WireframeDiagram } from "../document/wireframe-schemas";
import {
	CANVAS_SPEC_VERSION,
	canvasFrameNameBox,
	type CanvasFrameElement as FrameSceneElement,
	type CanvasElement as SceneElement,
	type CanvasSpec,
} from "@sketchi/drawing";
import { type Box } from "../layout/laid-component";
import {
	arrangeScreens,
	layoutScreen,
	type PlacedScreen,
	screenComponents,
	type WireframeLayout,
	wireframeFrameName,
} from "../layout/screen-layout";
import { screenNavigations } from "../layout/screen-navigations";
import { navigationArrows, wireframeScreenNodeId } from "./navigation-arrows";
import { paintScreen } from "./paint-screens";

const PADDING = 40;

function screenFrames(
	placed: readonly PlacedScreen[],
	origins: readonly { x: number; y: number }[],
): FrameSceneElement[] {
	return placed.map((screen, index) => ({
		type: "frame",
		id: `frame:${screen.screen.id}`,
		name: wireframeFrameName(screen.screen.name),
		x: origins[index]!.x,
		y: origins[index]!.y,
		width: screen.width,
		height: screen.height,
	}));
}

const offsetElement = (element: SceneElement, dx: number, dy: number): SceneElement =>
	element.type === "line" || element.type === "arrow"
		? ({
				...element,
				points: element.points.map((point) => ({ x: point.x + dx, y: point.y + dy })),
			} as SceneElement)
		: { ...element, x: element.x + dx, y: element.y + dy };

/** Place and paint once; scene and readout describe the same geometry. */
export function renderWireframeDiagram(diagram: WireframeDiagram): {
	scene: CanvasSpec;
	layout: WireframeLayout;
} {
	const placed = diagram.screens.map(layoutScreen);
	const origins = arrangeScreens(placed);
	const walks = placed.map((screen, index) => screenComponents(screen, origins[index]!));
	const navigations = screenNavigations(placed, origins, walks);
	const painted = placed.map((screen, index) =>
		paintScreen(screen, origins[index]!, walks[index]!),
	);
	// A screen a control opens carries a node id its arrow binds to.
	const opened = new Set(navigations.map((navigation) => navigation.target));
	const frames = screenFrames(placed, origins).map((frame, index) => {
		const id = placed[index]!.screen.id;
		return opened.has(id) ? { ...frame, nodeId: wireframeScreenNodeId(id) } : frame;
	});
	const arrows = navigationArrows(navigations);
	const nameBoxes = frames.map((frame) => canvasFrameNameBox(frame));
	const points = arrows.flatMap((arrow) => arrow.points);
	const left = Math.min(...frames.map((frame) => frame.x), ...points.map((point) => point.x));
	const top = Math.min(...nameBoxes.map((box) => box.y), ...points.map((point) => point.y));
	const dx = PADDING - left;
	const dy = PADDING - top;
	const elements: SceneElement[] = [
		...frames.map((frame) => offsetElement(frame, dx, dy)),
		...painted.flatMap((elements) => elements.map((element) => offsetElement(element, dx, dy))),
		...arrows.map((arrow) => offsetElement(arrow, dx, dy)),
	];
	const right = Math.max(
		...frames.map((frame) => frame.x + frame.width),
		...points.map((point) => point.x),
	);
	const bottom = Math.max(
		...frames.map((frame) => frame.y + frame.height),
		...points.map((point) => point.y),
	);
	const scene: CanvasSpec = {
		kind: "canvas",
		version: CANVAS_SPEC_VERSION,
		diagramId: diagram.id,
		title: diagram.title,
		width: Math.ceil(right + dx + PADDING),
		height: Math.ceil(bottom + dy + PADDING),
		accentColor: diagram.style.accentColor,
		backgroundColor: diagram.style.backgroundColor,
		elements,
		layers: [],
		layouts: [],
		zOrder: elements.map((element) => element.id),
	};
	const shift = (box: Box): Box => ({ ...box, x: box.x + dx, y: box.y + dy });
	const layout: WireframeLayout = {
		screens: placed.map((screen, index) => ({
			id: screen.screen.id,
			device: screen.screen.device,
			frame: shift(frames[index]!),
			widened: screen.widened,
			components: walks[index]!.map(({ readback }) => ({
				...readback,
				box: shift(readback.box),
			})),
		})),
		navigations: navigations.map((navigation) => ({
			screen: navigation.screen,
			path: navigation.path,
			target: navigation.target,
			routed: navigation.route !== undefined,
		})),
	};
	return { scene, layout };
}
