import { type ExcalidrawElement, type ExcalidrawScene, type ExcalidrawFile } from "./scene";
import {
	type CanvasConnectorElement as ArrowSceneElement,
	type CanvasFrameElement as FrameSceneElement,
	type CanvasIconElement as IconSceneElement,
	type CanvasLineElement as LineSceneElement,
	type CanvasShapeElement as NodeSceneElement,
	type CanvasSpec,
	type CanvasElement as SceneElement,
	type CanvasTextElement as TextSceneElement,
	boundLabelWidth,
	CANVAS_WIREFRAME_CORNER_RADIUS,
	canvasBoundTextBox,
	canvasBoundTextInset,
	canvasGroupIconBox,
	canvasIconElementBox,
	canvasIconForm,
	canvasNodeIconBox,
	canvasShapeOutline,
	canvasShapeStrokes,
	fnv1a32,
	canvasRoundsCorners,
	isCanvasComposedShape,
	SKETCHI_DIAGRAM_PALETTE,
	wrappedLabelWidth,
	wrapTextToWidth,
} from "../index";

import { generateKeyBetween } from "fractional-indexing";

import { fixedBoundEnds, focusBoundEnds } from "./bound-ends";
import { bindableShape, type RoutePoint, TEXT_HORIZONTAL_PADDING } from "./elements";
import { EXCALIDRAW_BINDING_GAP, type Point } from "./excalidraw-binding";
import { iconRecipeElements } from "./icon-recipe";

/** Excalidraw BinaryFileData: the image bytes an `image` element points at. */
export interface ExcalidrawBinaryFile {
	created: number;
	dataURL: string;
	id: string;
	lastRetrieved?: number;
	mimeType: string;
	version?: number;
}

const TEXT_LINE_HEIGHT = 1.35;
const ARROW_LABEL_WIDTH = 160;
const FIT_TARGET_WIDTH = 860;
const FIT_TARGET_HEIGHT = 340;
const MIN_INITIAL_ZOOM = 0.42;
const DEFAULT_TEXT_COLOR = SKETCHI_DIAGRAM_PALETTE.ink;
const DEFAULT_EXCALIDRAW_EXPORT_SOURCE = "https://sketchi.app";

/**
 * A route without repeated points and without the points that lie on a
 * straight run between their neighbours. Repeats go first: a bend drawn twice
 * would otherwise read as two points on straight runs, and both would go.
 */
function withoutStraightThroughPoints(route: readonly Point[]): Point[] {
	const distinct = route.filter(
		(point, index) =>
			index === 0 || point[0] !== route[index - 1]![0] || point[1] !== route[index - 1]![1],
	);
	if (distinct.length < 2) return [route[0]!, route.at(-1)!];
	return distinct.filter((point, index) => {
		const [before, after] = [distinct[index - 1], distinct[index + 1]];
		if (!before || !after) return true;
		return !(
			(before[0] === point[0] && after[0] === point[0]) ||
			(before[1] === point[1] && after[1] === point[1])
		);
	});
}

/**
 * Whether a shape's ports carry meaning: an ER table's rows, or a class box's
 * sides. Only an elbow arrow's fixed point keeps an end on its row when the
 * shape moves off the line's axis; a focus keeps only the line's aim.
 */
function holdsRows(element: ExcalidrawElement | undefined): boolean {
	const customData = element?.customData;
	if (customData === null || typeof customData !== "object") return false;
	const role = (customData as Record<string, unknown>)["sketchiRendererRole"];
	return role === "er-table" || role === "class-box";
}

/**
 * A connector's absolute points, its bindings and its kind, so a person's first
 * touch in Excalidraw leaves the whole route where it is drawn and later drags
 * move only the runs into the moved shape:
 * - A curve stays a curved arrow through its points.
 * - A straight route is an arrow that is not elbowed, which Excalidraw moves
 *   whole with either end, aimed by focus.
 * - A longer route is an elbow arrow whose inner runs are pinned
 *   (fixedSegments): Excalidraw keeps them and redraws only the runs into a
 *   moved shape, square.
 * - A route with one bend, which has no inner run to pin and which Excalidraw
 *   would route afresh on the first touch, and a route Excalidraw would read
 *   leaving a shape some other way than drawn, which it would redraw with a
 *   detour, are sharp polylines: Excalidraw keeps every bend and re-aims only
 *   the run into a moved shape.
 * A line to an ER table or a class box is an elbow arrow at fixed points, so
 * each end keeps its row; its inner runs are pinned where it has them. An end
 * Excalidraw cannot keep on a straight route or a polyline, as on a run along
 * its shape's side, binds as an elbow end instead.
 */
function boundRoute(input: {
	/** Whether the route is a curve, drawn smooth through its points. */
	curved: boolean;
	endShape: ExcalidrawElement | undefined;
	endId: string | undefined;
	points: readonly RoutePoint[];
	startShape: ExcalidrawElement | undefined;
	startId: string | undefined;
}) {
	const drawn = input.points.map((point): Point => [point.x, point.y]);
	const route = input.curved ? drawn : withoutStraightThroughPoints(drawn);
	const [startShape, endShape] = [bindableShape(input.startShape), bindableShape(input.endShape)];
	const binding = <Body extends object>(elementId: string | undefined, body: Body) =>
		elementId === undefined ? null : { elementId, ...body };
	const elbow = (bound = fixedBoundEnds(route, startShape, endShape)) => {
		const [origin] = bound.points as [Point, ...Point[]];
		const local = bound.points.map((point): Point => [point[0] - origin[0], point[1] - origin[1]]);
		return {
			elbowed: true,
			fixedSegments: local.slice(2, -1).map((end, offset) => ({
				index: offset + 2,
				start: [...local[offset + 1]!],
				end: [...end],
			})),
			points: bound.points,
			roundness: null,
			startBinding: binding(input.startId, {
				focus: 0,
				gap: 0,
				fixedPoint: bound.start ? [...bound.start] : null,
			}),
			endBinding: binding(input.endId, {
				focus: 0,
				gap: 0,
				fixedPoint: bound.end ? [...bound.end] : null,
			}),
		};
	};
	if (!input.curved && [input.startShape, input.endShape].some(holdsRows)) return elbow();
	const pinned =
		!input.curved && route.length > 3 ? fixedBoundEnds(route, startShape, endShape) : undefined;
	if (pinned?.readsAsDrawn) return elbow(pinned);
	const bound = focusBoundEnds(route, startShape, endShape);
	const square = route
		.slice(1)
		.every((point, index) => point[0] === route[index]![0] || point[1] === route[index]![1]);
	if (!bound.kept && !input.curved && square) return elbow(pinned);
	const unbound = { focus: 0, gap: EXCALIDRAW_BINDING_GAP };
	return {
		elbowed: false,
		fixedSegments: null,
		points: bound.points,
		roundness: input.curved ? { type: 2 } : route.length > 2 ? null : { type: 2 },
		startBinding: binding(input.startId, bound.start ?? unbound),
		endBinding: binding(input.endId, bound.end ?? unbound),
	};
}

function initialZoomForScene(scene: CanvasSpec): number {
	const zoom = Math.min(
		1,
		FIT_TARGET_WIDTH / Math.max(scene.width, 1),
		FIT_TARGET_HEIGHT / Math.max(scene.height, 1),
	);

	return Math.max(MIN_INITIAL_ZOOM, Math.round(zoom * 100) / 100);
}

function elementBase(id: string, element?: CanvasSpec["elements"][number]) {
	const seed = fnv1a32(id, "seed");
	return {
		id,
		angle: 0,
		fillStyle: element && "fillStyle" in element ? (element.fillStyle ?? "solid") : "solid",
		frameId: element?.frameId ?? null,
		groupIds: [...(element?.groupIds ?? [])],
		// Reserve the serialized property position; assign only after z-order sorting.
		index: null,
		isDeleted: false,
		link: null,
		locked: element?.locked ?? false,
		opacity: element?.opacity ?? 100,
		roughness: element && "roughness" in element ? (element.roughness ?? 1) : 1,
		seed,
		strokeStyle: element && "strokeStyle" in element ? (element.strokeStyle ?? "solid") : "solid",
		strokeWidth: element && "strokeWidth" in element ? (element.strokeWidth ?? 2) : 2,
		updated: 1,
		version: 1,
		versionNonce: seed + 1,
	};
}

function textHeight(text: string, fontSize: number, lineHeight = TEXT_LINE_HEIGHT): number {
	return Math.ceil(text.split("\n").length * fontSize * lineHeight);
}

/** Excalidraw computeBoundTextPosition for top- and bottom-aligned labels. */
function boundTextTop(
	container: NodeSceneElement,
	height: number,
	verticalAlign: "bottom" | "top",
): number {
	const top = container.y + canvasBoundTextInset(container).y;
	return verticalAlign === "top" ? top : top + canvasBoundTextBox(container).height - height;
}

function textElement(input: {
	container?: NodeSceneElement;
	containerId?: string;
	element?: TextSceneElement;
	fontSize: number;
	id: string;
	locked?: boolean;
	maxWidth: number;
	textColor?: string;
	text: string;
	wrap?: boolean;
	x: number;
	y: number;
}): ExcalidrawElement {
	// Excalidraw paints restored text at its stored wrap and size until the text
	// is edited, so a line wider than its stored box is clipped on first paint.
	// Connector labels have no container height to respect and wrap to fit; node
	// labels arrive wrapped and their nodes sized by the renderer or the author.
	const text = input.wrap
		? wrapTextToWidth(input.text, input.maxWidth, input.fontSize)
		: input.text;
	const width = input.wrap
		? wrappedLabelWidth(text, input.fontSize, input.maxWidth)
		: boundLabelWidth(text, input.fontSize, input.maxWidth);
	const lineHeight = input.element?.lineHeight ?? TEXT_LINE_HEIGHT;
	const height = textHeight(text, input.fontSize, lineHeight);
	const verticalAlign = input.element?.verticalAlign;

	return {
		...elementBase(input.id, input.element),
		...(input.locked === undefined ? {} : { locked: input.locked }),
		type: "text",
		x: input.x - width / 2,
		y:
			input.container && (verticalAlign === "bottom" || verticalAlign === "top")
				? boundTextTop(input.container, height, verticalAlign)
				: input.y - height / 2,
		width,
		height,
		backgroundColor: "transparent",
		boundElements: null,
		containerId: input.containerId ?? null,
		fontFamily:
			input.element?.fontFamily === "mono" ? 3 : input.element?.fontFamily === "sans" ? 2 : 5,
		fontSize: input.fontSize,
		lineHeight,
		originalText: input.text,
		roundness: null,
		strokeColor: input.textColor ?? DEFAULT_TEXT_COLOR,
		text,
		textAlign: input.element?.textAlign ?? "center",
		verticalAlign: input.element?.verticalAlign ?? "middle",
		// Unbound text with autoResize re-flows to one line on edit; keep wrapped
		// connector labels at their stored width instead.
		autoResize: !(input.wrap && !input.containerId),
	};
}

function utf8Base64(text: string): string {
	const bytes = new TextEncoder().encode(text);
	let binary = "";
	for (let index = 0; index < bytes.length; index += 0x8000) {
		binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
	}
	return btoa(binary);
}

/** Content-addressed so equal artwork shares one file across scenes. */
function iconFileId(slug: string, svg: string): string {
	return `sketchi-icon-${slug}-${fnv1a32(svg, "hex", "utf16")}`;
}

function iconFile(id: string, svg: string): ExcalidrawBinaryFile {
	return {
		id,
		mimeType: "image/svg+xml",
		dataURL: `data:image/svg+xml;base64,${utf8Base64(svg)}`,
		created: 1,
		lastRetrieved: 1,
	};
}

/** Group that moves a node's shape, label, logo and outline strokes together. */
function logoGroupId(node: NodeSceneElement): string {
	return isCanvasComposedShape(node.shape) ? `${node.id}:shape` : `${node.id}:logo`;
}

/**
 * The strokes that draw a composed shape (a cylinder, pipe or document) over
 * its bindable box, each a line, smooth along an arc; under them, when the
 * node asks for a fill, its outline as one filled line with no stroke. None of
 * them binds, so lines meet the shape only at its box.
 */
function shapeStrokeElements(input: {
	id: (index: number) => string;
	scene: CanvasSpec;
	shape: NodeSceneElement;
}): ExcalidrawElement[] {
	const { shape } = input;
	if (!isCanvasComposedShape(shape.shape)) return [];
	const composed = { ...shape, shape: shape.shape };
	const strokes = [
		...(shape.fillColor
			? [{ fill: shape.fillColor, points: canvasShapeOutline(composed), smooth: false }]
			: []),
		...canvasShapeStrokes(composed).map((stroke) => ({ ...stroke, fill: undefined })),
	];
	return strokes.map((stroke, index) => {
		const [start] = stroke.points;
		const xs = stroke.points.map((point) => point.x);
		const ys = stroke.points.map((point) => point.y);
		return {
			...elementBase(input.id(index), shape),
			groupIds: [logoGroupId(shape), ...(shape.groupIds ?? [])],
			type: "line",
			x: start!.x,
			y: start!.y,
			width: Math.max(...xs) - Math.min(...xs),
			height: Math.max(...ys) - Math.min(...ys),
			backgroundColor: stroke.fill ?? "transparent",
			boundElements: null,
			customData: { sketchiShapeStroke: shape.shape },
			endArrowhead: null,
			endBinding: null,
			lastCommittedPoint: null,
			points: stroke.points.map((point) => [point.x - start!.x, point.y - start!.y]),
			// Hand-drawn jitter along a short arc reads as a dent; the outline stays
			// crisp unless the node asks for a rougher hand.
			roughness: shape.roughness ?? 0,
			roundness: stroke.smooth ? { type: 2 } : null,
			startArrowhead: null,
			startBinding: null,
			strokeColor: stroke.fill ? "transparent" : (shape.strokeColor ?? input.scene.accentColor),
		};
	});
}

/** What a logo sits on: its node's own solid fill, else the canvas. */
function iconPaper(node: NodeSceneElement | FrameSceneElement, scene: CanvasSpec): string {
	const solid = (node.fillStyle ?? "solid") === "solid";
	return node.fillColor && node.fillColor !== "transparent" && solid
		? node.fillColor
		: scene.backgroundColor;
}

function iconBox(node: NodeSceneElement | FrameSceneElement) {
	const group = node.type === "frame" || node.rendererRole === "zone";
	return group ? canvasGroupIconBox(node) : canvasNodeIconBox(node);
}

function iconImageElement(input: {
	fileId: string;
	id: string;
	node: NodeSceneElement | FrameSceneElement;
}): ExcalidrawElement | null {
	const { node } = input;
	const group = node.type === "frame" || node.rendererRole === "zone";
	const box = iconBox(node);
	if (!box || !node.icon) return null;
	return {
		...elementBase(input.id, node),
		// A frame's logo is one of its children, so it moves with the frame;
		// Excalidraw cannot group a frame. Other logos share their shape's group.
		...(node.type === "frame"
			? { frameId: node.id, groupIds: [] }
			: { groupIds: [logoGroupId(node), ...(node.groupIds ?? [])] }),
		type: "image",
		x: box.x,
		y: box.y,
		width: box.width,
		height: box.height,
		backgroundColor: "transparent",
		boundElements: null,
		crop: null,
		customData: group ? { sketchiGroupIcon: node.icon.slug } : { sketchiNodeIcon: node.icon.slug },
		fileId: input.fileId,
		roundness: null,
		scale: [1, 1],
		status: "saved",
		strokeColor: "transparent",
	};
}

/**
 * A node's or frame's logo: its hand-drawn recipe as native elements, or the
 * embedded SVG as one image when the icon asks for its exact mark or the
 * slug has no recipe. Empty when the scene embeds neither.
 */
function iconElements(input: {
	files: Record<string, ExcalidrawBinaryFile>;
	ink: string;
	node: NodeSceneElement | FrameSceneElement;
	scene: CanvasSpec;
	usedElementIds: Set<string>;
}): ExcalidrawElement[] {
	const { node, scene } = input;
	const asset =
		node.icon && scene.icons && Object.hasOwn(scene.icons, node.icon.slug)
			? scene.icons[node.icon.slug]
			: undefined;
	const form = node.icon ? canvasIconForm(node.icon, asset) : undefined;
	if (!node.icon || !asset || !form) return [];
	if (form === "svg" && asset.svg !== undefined) {
		const fileId = iconFileId(node.icon.slug, asset.svg);
		const image = iconImageElement({
			fileId,
			id: iconElementId(node, input.usedElementIds),
			node,
		});
		if (!image) return [];
		input.files[fileId] ??= iconFile(fileId, asset.svg);
		return [image];
	}
	const box = iconBox(node);
	if (!box || !asset.recipe) return [];
	const group = node.type === "frame" || node.rendererRole === "zone";
	return iconRecipeElements(asset.recipe, {
		box: { x: box.x, y: box.y, size: box.width },
		id: iconElementId(node, input.usedElementIds, asset.recipe.parts.length),
		// A frame's logo is one of its children; a node's sits in the node's frame.
		...(node.type === "frame"
			? { frameId: node.id, groupIds: [] }
			: {
					frameId: node.frameId ?? null,
					groupIds: [logoGroupId(node), ...(node.groupIds ?? [])],
				}),
		ink: input.ink,
		paper: iconPaper(node, scene),
		customData: group ? { sketchiGroupIcon: node.icon.slug } : { sketchiNodeIcon: node.icon.slug },
		...(node.roughness === undefined ? {} : { roughness: node.roughness }),
		...(node.locked === undefined ? {} : { locked: node.locked }),
		...(node.opacity === undefined ? {} : { opacity: node.opacity }),
	});
}

/**
 * A standalone icon: its recipe as native elements grouped under the icon's
 * id, or its embedded SVG as one image, in the largest square its box holds.
 * Empty when the scene embeds neither form.
 */
function standaloneIconElements(input: {
	element: IconSceneElement;
	files: Record<string, ExcalidrawBinaryFile>;
	scene: CanvasSpec;
	usedElementIds: Set<string>;
}): ExcalidrawElement[] {
	const { element, scene } = input;
	const asset =
		scene.icons && Object.hasOwn(scene.icons, element.slug) ? scene.icons[element.slug] : undefined;
	const form = canvasIconForm(element, asset);
	const box = canvasIconElementBox(element);
	const customData = { sketchiIcon: element.slug };
	if (form === "svg" && asset?.svg !== undefined) {
		const fileId = iconFileId(element.slug, asset.svg);
		input.files[fileId] ??= iconFile(fileId, asset.svg);
		// Excalidraw's SVG export selects image symbols by id, so it must be a CSS identifier.
		const safeId = element.id.replace(/[^\w-]/gu, "-");
		const id = safeId === element.id ? safeId : claimElementId(safeId, input.usedElementIds);
		return [
			{
				...elementBase(id, element),
				type: "image",
				...box,
				backgroundColor: "transparent",
				boundElements: null,
				crop: null,
				customData,
				fileId,
				roughness: 1,
				roundness: null,
				scale: [1, 1],
				status: "saved",
				strokeColor: "transparent",
				strokeWidth: 2,
			},
		];
	}
	if (form !== "recipe" || !asset?.recipe) return [];
	return iconRecipeElements(asset.recipe, {
		box: { x: box.x, y: box.y, size: box.width },
		id: claimElementId(
			`${element.id.replace(/[^\w-]/gu, "-")}-mark`,
			input.usedElementIds,
			asset.recipe.parts.length,
		),
		frameId: element.frameId ?? null,
		groupIds: [...(element.groupIds ?? [])],
		ink: DEFAULT_TEXT_COLOR,
		paper: scene.backgroundColor,
		customData,
		...(element.locked === undefined ? {} : { locked: element.locked }),
		...(element.opacity === undefined ? {} : { opacity: element.opacity }),
	});
}

function shapeElement(input: {
	arrowIds: readonly string[];
	scene: CanvasSpec;
	shape: NodeSceneElement;
	text?: TextSceneElement;
}): ExcalidrawElement {
	const height = input.shape.height;
	const shapeType = input.shape.shape === "circle" ? "ellipse" : input.shape.shape;
	const boundElements = [
		...(input.text && input.shape.shape !== "polygon" ? [{ id: input.text.id, type: "text" }] : []),
		...input.arrowIds.map((id) => ({ id, type: "arrow" })),
	];

	if (input.shape.shape === "polygon") {
		const points = input.shape.points ?? [
			{ x: input.shape.width / 2, y: 0 },
			{ x: input.shape.width, y: input.shape.height },
			{ x: 0, y: input.shape.height },
		];
		const [first] = points;
		return {
			...elementBase(input.shape.id, input.shape),
			type: "line",
			x: input.shape.x,
			y: input.shape.y,
			width: input.shape.width,
			height: input.shape.height,
			backgroundColor: input.shape.fillColor ?? "transparent",
			boundElements: input.arrowIds.map((id) => ({ id, type: "arrow" })),
			customData: {
				sketchiShape: "polygon",
				...(input.shape.rendererRole ? { sketchiRendererRole: input.shape.rendererRole } : {}),
			},
			endArrowhead: null,
			endBinding: null,
			lastCommittedPoint: null,
			points: [...points, first].map((point) => [point.x, point.y]),
			roundness: null,
			startArrowhead: null,
			startBinding: null,
			strokeColor: input.shape.strokeColor ?? input.scene.accentColor,
		};
	}

	// A composed shape's box only binds its label and lines; its strokes draw it.
	if (isCanvasComposedShape(input.shape.shape))
		return {
			...elementBase(input.shape.id, input.shape),
			groupIds: [logoGroupId(input.shape), ...(input.shape.groupIds ?? [])],
			type: "rectangle",
			x: input.shape.x,
			y: input.shape.y,
			width: input.shape.width,
			height,
			backgroundColor: "transparent",
			boundElements: boundElements.length > 0 ? boundElements : null,
			customData: { sketchiShape: input.shape.shape },
			roundness: null,
			strokeColor: "transparent",
		};

	return {
		...elementBase(input.shape.id, input.shape),
		type: shapeType,
		x: input.shape.x,
		y: input.shape.y,
		width: input.shape.width,
		height,
		backgroundColor: input.shape.fillColor ?? "transparent",
		boundElements: boundElements.length > 0 ? boundElements : null,
		roundness: canvasRoundsCorners(input.shape)
			? input.shape.rendererRole === "wireframe-widget"
				? { type: 3, value: CANVAS_WIREFRAME_CORNER_RADIUS }
				: { type: 3 }
			: null,
		strokeColor: input.shape.strokeColor ?? input.scene.accentColor,
		...(input.shape.rendererRole
			? { customData: { sketchiRendererRole: input.shape.rendererRole } }
			: {}),
	};
}

function lastArrowPoint(arrow: ArrowSceneElement) {
	return arrow.points[arrow.points.length - 1] ?? arrow.points[0];
}

function arrowElement(input: {
	arrow: ArrowSceneElement;
	scene: CanvasSpec;
	sourceShape: ExcalidrawElement | undefined;
	targetShape: ExcalidrawElement | undefined;
	text?: TextSceneElement;
}): ExcalidrawElement {
	const route = boundRoute({
		curved: input.arrow.curved === true,
		points: input.arrow.points,
		startShape: input.sourceShape,
		startId: input.sourceShape?.id ?? "",
		endShape: input.targetShape,
		endId: input.targetShape?.id ?? "",
	});
	const { elbowed } = route;
	const [start] = route.points as [Point, ...Point[]];
	const end = route.points[route.points.length - 1] ?? start;

	return {
		...elementBase(input.arrow.id, input.arrow),
		type: "arrow",
		x: start[0],
		y: start[1],
		width: end[0] - start[0],
		height: end[1] - start[1],
		backgroundColor: "transparent",
		boundElements: input.text
			? input.text.containerId === input.arrow.id
				? [{ id: input.text.id, type: "text" }]
				: null
			: input.arrow.label
				? [{ id: `${input.arrow.id}:label`, type: "text" }]
				: null,
		elbowed,
		endArrowhead: input.arrow.endArrowhead === undefined ? "arrow" : input.arrow.endArrowhead,
		endBinding: route.endBinding,
		...(elbowed
			? {
					fixedSegments: route.fixedSegments,
					startIsSpecial: null,
					endIsSpecial: null,
				}
			: {}),
		points: route.points.map((point) => [point[0] - start[0], point[1] - start[1]]),
		roundness: route.roundness,
		startArrowhead: input.arrow.startArrowhead ?? null,
		startBinding: route.startBinding,
		strokeColor: input.arrow.strokeColor ?? input.scene.accentColor,
		strokeStyle: input.arrow.strokeStyle ?? "solid",
	};
}

function lineElement(input: {
	element: LineSceneElement;
	elementsById: ReadonlyMap<string, ExcalidrawElement>;
	scene: CanvasSpec;
}): ExcalidrawElement {
	const hasArrow =
		input.element.startArrowhead !== undefined ||
		input.element.endArrowhead !== undefined ||
		input.element.startBinding !== undefined ||
		input.element.endBinding !== undefined;
	const boundTo = (binding: LineSceneElement["startBinding"]) =>
		binding ? input.elementsById.get(binding.elementId) : undefined;
	const [startShape, endShape] = [
		boundTo(input.element.startBinding),
		boundTo(input.element.endBinding),
	];
	const drawn = input.element.points.map((point): Point => [point.x, point.y]);
	// A plain line keeps its points and binds nothing.
	const route = hasArrow
		? boundRoute({
				curved: false,
				points: input.element.points,
				startShape,
				startId: startShape?.id,
				endShape,
				endId: endShape?.id,
			})
		: {
				elbowed: false,
				fixedSegments: null,
				points: drawn,
				roundness: drawn.length > 2 ? { type: 2 } : null,
				startBinding: null,
				endBinding: null,
			};
	const { elbowed } = route;
	const [start] = route.points as [Point, ...Point[]];
	const end = route.points[route.points.length - 1] ?? start;
	return {
		...elementBase(input.element.id, input.element),
		type: hasArrow ? "arrow" : "line",
		x: start[0],
		y: start[1],
		width: end[0] - start[0],
		height: end[1] - start[1],
		backgroundColor: input.element.fillColor ?? "transparent",
		boundElements: null,
		...(hasArrow ? { elbowed } : {}),
		endArrowhead: input.element.endArrowhead ?? null,
		endBinding: route.endBinding,
		...(elbowed
			? {
					fixedSegments: route.fixedSegments,
					startIsSpecial: null,
					endIsSpecial: null,
				}
			: {}),
		points: route.points.map((point) => [point[0] - start[0], point[1] - start[1]]),
		roundness: route.roundness,
		startArrowhead: input.element.startArrowhead ?? null,
		startBinding: route.startBinding,
		strokeColor: input.element.strokeColor ?? input.scene.accentColor,
	};
}

function frameElement(input: { element: FrameSceneElement; scene: CanvasSpec }): ExcalidrawElement {
	return {
		...elementBase(input.element.id, input.element),
		type: "frame",
		x: input.element.x,
		y: input.element.y,
		width: input.element.width,
		height: input.element.height,
		backgroundColor: input.element.fillColor ?? "transparent",
		boundElements: null,
		name: input.element.name ?? null,
		roundness: null,
		strokeColor: input.element.strokeColor ?? input.scene.accentColor,
	};
}

function arrowLabelElement(input: { arrow: ArrowSceneElement }): ExcalidrawElement | null {
	if (!input.arrow.label) {
		return null;
	}

	const start = input.arrow.points[0];
	const end = lastArrowPoint(input.arrow);
	return textElement({
		id: `${input.arrow.id}:label`,
		containerId: input.arrow.id,
		fontSize: 13,
		...(input.arrow.locked === undefined ? {} : { locked: input.arrow.locked }),
		maxWidth: ARROW_LABEL_WIDTH,
		...(input.arrow.textColor ? { textColor: input.arrow.textColor } : {}),
		text: input.arrow.label,
		wrap: true,
		x: (start.x + end.x) / 2,
		y: (start.y + end.y) / 2 - 10,
	});
}

function collectBoundArrowsByElement(
	nodes: readonly NodeSceneElement[],
	frames: readonly FrameSceneElement[],
	arrows: readonly ArrowSceneElement[],
	lines: readonly LineSceneElement[],
): Map<string, string[]> {
	const result = new Map<string, string[]>();
	const elementIdByNodeId = new Map([
		...nodes.map((node) => [node.nodeId, node.id] as const),
		...frames.flatMap((frame) =>
			frame.nodeId === undefined ? [] : [[frame.nodeId, frame.id] as const],
		),
	]);

	for (const arrow of arrows) {
		for (const nodeId of [arrow.sourceNodeId, arrow.targetNodeId]) {
			const shapeId = elementIdByNodeId.get(nodeId);
			if (!shapeId) continue;
			result.set(shapeId, [...(result.get(shapeId) ?? []), arrow.id]);
		}
	}
	for (const line of lines) {
		for (const binding of [line.startBinding, line.endBinding]) {
			if (!binding) continue;
			result.set(binding.elementId, [...(result.get(binding.elementId) ?? []), line.id]);
		}
	}

	return result;
}

function isNode(element: CanvasSpec["elements"][number]): element is NodeSceneElement {
	return element.type === "node";
}

function isText(element: CanvasSpec["elements"][number]): element is TextSceneElement {
	return element.type === "text";
}

function isArrow(element: CanvasSpec["elements"][number]): element is ArrowSceneElement {
	return element.type === "arrow";
}

function isLine(element: CanvasSpec["elements"][number]): element is LineSceneElement {
	return element.type === "line";
}

function isFrame(element: CanvasSpec["elements"][number]): element is FrameSceneElement {
	return element.type === "frame";
}

function applyLayerSemantics(scene: CanvasSpec): SceneElement[] {
	const layersById = new Map(scene.layers.map((layer) => [layer.id, layer]));
	const layerVisibleElements = scene.elements.filter((element) => {
		const layer = element.layerId ? layersById.get(element.layerId) : undefined;
		return layer?.visible !== false;
	});
	// Connectors end at nodes, or at frames that carry a node id (composite states).
	const visibleNodeIds = new Set(
		layerVisibleElements.flatMap((element) =>
			element.type === "node"
				? [element.nodeId]
				: element.type === "frame" && element.nodeId !== undefined
					? [element.nodeId]
					: [],
		),
	);
	const connectionSafeElements = layerVisibleElements.filter(
		(element) =>
			element.type !== "arrow" ||
			(visibleNodeIds.has(element.sourceNodeId) && visibleNodeIds.has(element.targetNodeId)),
	);
	const visibleContainerIds = new Set(
		connectionSafeElements.flatMap((element) => (element.type === "text" ? [] : [element.id])),
	);
	const visibleElements = connectionSafeElements.filter(
		(element) =>
			element.type !== "text" ||
			!element.containerId ||
			visibleContainerIds.has(element.containerId),
	);
	const visibleElementIds = new Set(visibleElements.map((element) => element.id));

	return visibleElements.map((element) => {
		const layer = element.layerId ? layersById.get(element.layerId) : undefined;
		const { frameId: _frameId, ...withoutFrame } = element;
		const visibleElement =
			element.frameId && !visibleElementIds.has(element.frameId) ? withoutFrame : element;
		return {
			...visibleElement,
			...(layer?.locked === true ? { locked: true } : {}),
		};
	});
}

function synthesizeNodeLabels(sourceElements: readonly SceneElement[]): {
	textElements: TextSceneElement[];
	generatedLabelSourceIds: Map<string, string>;
} {
	const nodes = sourceElements.filter(isNode);
	const textElements = sourceElements.filter(isText);
	const usedElementIds = new Set(sourceElements.map((element) => element.id));
	const generatedLabelSourceIds = new Map<string, string>();
	const explicitlyLabeledNodeIds = new Set(
		textElements.flatMap((element) => (element.containerId ? [element.containerId] : [])),
	);
	for (const node of nodes) {
		if (explicitlyLabeledNodeIds.has(node.id) || node.rendererRole) {
			continue;
		}
		const baseId = `__sketchi_node_label__${node.id}`;
		let id = baseId;
		let suffix = 2;
		while (usedElementIds.has(id)) {
			id = `${baseId}:${suffix}`;
			suffix += 1;
		}
		usedElementIds.add(id);
		generatedLabelSourceIds.set(id, node.id);
		textElements.push({
			type: "text",
			id,
			containerId: node.id,
			...(node.frameId ? { frameId: node.frameId } : {}),
			...(node.groupIds ? { groupIds: [...node.groupIds] } : {}),
			...(node.layerId ? { layerId: node.layerId } : {}),
			...(node.locked !== undefined ? { locked: node.locked } : {}),
			...(node.opacity !== undefined ? { opacity: node.opacity } : {}),
			...(node.textColor ? { textColor: node.textColor } : {}),
			x: node.x + node.width / 2,
			y: node.y + node.height / 2,
			text: node.label,
			fontSize: 16,
			maxWidth: Math.max(1, node.width - TEXT_HORIZONTAL_PADDING),
		});
	}
	return { textElements, generatedLabelSourceIds };
}

/**
 * A logo's id, unique in the scene with every `${id}-${part}` id its hand-drawn
 * parts take, all reserved before any is emitted.
 */
function iconElementId(
	node: NodeSceneElement | FrameSceneElement,
	usedElementIds: Set<string>,
	parts = 0,
): string {
	// Excalidraw's SVG export selects per-element image symbols by id, so the
	// id must be a valid CSS identifier fragment (node ids contain colons).
	return claimElementId(`${node.id.replace(/[^\w-]/gu, "-")}-icon`, usedElementIds, parts);
}

/** An unused id from a base, with every `${id}-${part}` id its parts take reserved too. */
function claimElementId(baseId: string, usedElementIds: Set<string>, parts = 0): string {
	const claimed = (id: string) => [
		id,
		...Array.from({ length: parts }, (_, index) => `${id}-${index}`),
	];
	let id = baseId;
	let suffix = 2;
	while (claimed(id).some((candidate) => usedElementIds.has(candidate))) {
		id = `${baseId}-${suffix}`;
		suffix += 1;
	}
	for (const candidate of claimed(id)) usedElementIds.add(candidate);
	return id;
}

/** An id for a composed shape's stroke, unique in the scene. */
function strokeElementId(
	node: NodeSceneElement,
	index: number,
	usedElementIds: Set<string>,
): string {
	const baseId = `${node.id}:stroke-${index}`;
	let id = baseId;
	let suffix = 2;
	while (usedElementIds.has(id)) {
		id = `${baseId}-${suffix}`;
		suffix += 1;
	}
	usedElementIds.add(id);
	return id;
}

function buildElements(
	scene: CanvasSpec,
	sourceElements: readonly SceneElement[],
	textElements: readonly TextSceneElement[],
	files: Record<string, ExcalidrawBinaryFile>,
	generatedSourceIds: Map<string, string>,
): ExcalidrawElement[] {
	const nodes = sourceElements.filter(isNode);
	const usedElementIds = new Set([
		...sourceElements.map((element) => element.id),
		...textElements.map((element) => element.id),
	]);
	const logoNodesById = new Map<string, NodeSceneElement>();
	const textByContainerId = new Map<string, TextSceneElement>();
	for (const text of textElements) {
		if (text.containerId) textByContainerId.set(text.containerId, text);
	}
	const arrows = sourceElements.filter(isArrow);
	const lines = sourceElements.filter(isLine);
	const arrowsByElement = collectBoundArrowsByElement(
		nodes,
		sourceElements.filter(isFrame),
		arrows,
		lines,
	);
	const shapeElementsByNodeId = new Map<string, ExcalidrawElement>();
	const elements: ExcalidrawElement[] = [];
	for (const node of nodes) {
		const text = textByContainerId.get(node.id);
		const shape = shapeElement({
			scene,
			shape: node,
			arrowIds: arrowsByElement.get(node.id) ?? [],
			...(text ? { text } : {}),
		});

		shapeElementsByNodeId.set(node.nodeId, shape);
		elements.push(shape);
		if (isCanvasComposedShape(node.shape)) {
			const strokes = shapeStrokeElements({
				id: (index) => strokeElementId(node, index, usedElementIds),
				scene,
				shape: node,
			});
			for (const stroke of strokes) generatedSourceIds.set(stroke.id, node.id);
			elements.push(...strokes);
			logoNodesById.set(node.id, node);
		}

		const icon = iconElements({
			files,
			ink: text?.textColor ?? node.textColor ?? DEFAULT_TEXT_COLOR,
			node,
			scene,
			usedElementIds,
		});
		if (icon.length === 0) continue;
		shape.groupIds = [logoGroupId(node), ...(node.groupIds ?? [])];
		for (const part of icon) generatedSourceIds.set(part.id, node.id);
		logoNodesById.set(node.id, node);
		elements.push(...icon);
	}

	for (const frame of sourceElements.filter(isFrame)) {
		const renderedFrame = frameElement({
			element: frame,
			scene,
		});
		const arrowIds = arrowsByElement.get(frame.id) ?? [];
		renderedFrame.boundElements = arrowIds.length
			? arrowIds.map((id) => ({ id, type: "arrow" }))
			: null;
		// A composite state's transitions bind to its frame.
		if (frame.nodeId !== undefined) shapeElementsByNodeId.set(frame.nodeId, renderedFrame);
		elements.push(renderedFrame);
		const icon = iconElements({
			files,
			ink: DEFAULT_TEXT_COLOR,
			node: frame,
			scene,
			usedElementIds,
		});
		for (const part of icon) generatedSourceIds.set(part.id, frame.id);
		elements.push(...icon);
	}

	for (const element of sourceElements) {
		if (element.type !== "icon") continue;
		const parts = standaloneIconElements({ element, files, scene, usedElementIds });
		for (const part of parts) {
			if (part.id !== element.id) generatedSourceIds.set(part.id, element.id);
		}
		elements.push(...parts);
	}

	for (const text of textElements) {
		const containerNode = nodes.find(
			(node) => node.id === text.containerId && node.shape !== "polygon",
		);
		const arrowContainer = arrows.some((arrow) => arrow.id === text.containerId);
		const positionedArrow = arrows.find((arrow) => text.id === `${arrow.id}:label`);
		const supportedContainer = text.containerId && (containerNode || arrowContainer);
		const textColor = text.textColor ?? positionedArrow?.textColor;
		const label = textElement({
			...(containerNode ? { container: containerNode } : {}),
			element: text,
			id: text.id,
			...(supportedContainer ? { containerId: text.containerId } : {}),
			fontSize: text.fontSize,
			maxWidth: text.maxWidth ?? 160,
			...(textColor ? { textColor } : {}),
			text: text.text,
			wrap: arrowContainer || Boolean(positionedArrow),
			x: text.x,
			y: text.y,
		});
		const logoNode = containerNode ? logoNodesById.get(containerNode.id) : undefined;
		if (logoNode) {
			label.groupIds = [logoGroupId(logoNode), ...(text.groupIds ?? [])];
		}
		elements.push(label);
	}

	for (const arrow of arrows) {
		const text =
			textByContainerId.get(arrow.id) ??
			textElements.find((text) => text.id === `${arrow.id}:label`);
		elements.push(
			arrowElement({
				arrow,
				scene,
				sourceShape: shapeElementsByNodeId.get(arrow.sourceNodeId),
				targetShape: shapeElementsByNodeId.get(arrow.targetNodeId),
				...(text ? { text } : {}),
			}),
		);
		const label = arrow.label && !text ? arrowLabelElement({ arrow }) : null;
		if (label) {
			elements.push(label);
		}
	}

	const excalidrawElementsById = new Map(elements.map((element) => [element.id, element]));
	for (const line of lines) {
		elements.push(
			lineElement({
				element: line,
				elementsById: excalidrawElementsById,
				scene,
			}),
		);
		if (line.label) {
			const start = line.points[0];
			const end = line.points[line.points.length - 1] ?? start;
			elements.push(
				textElement({
					id: `${line.id}:label`,
					fontSize: 13,
					...(line.locked === undefined ? {} : { locked: line.locked }),
					maxWidth: ARROW_LABEL_WIDTH,
					...(line.textColor ? { textColor: line.textColor } : {}),
					text: line.label,
					wrap: true,
					x: (start.x + end.x) / 2,
					y: (start.y + end.y) / 2 - 10,
				}),
			);
		}
	}

	return elements;
}

function applyZOrder(
	scene: CanvasSpec,
	elements: ExcalidrawElement[],
	generatedSourceIds: ReadonlyMap<string, string>,
): void {
	const zOrder = new Map(scene.zOrder.map((id, index) => [id, index]));
	const sourceIdForElement = (element: ExcalidrawElement): string => {
		if (zOrder.has(element.id)) return element.id;
		const generatedSourceId = generatedSourceIds.get(element.id);
		if (generatedSourceId) return generatedSourceId;
		return element.id.endsWith(":label") ? element.id.slice(0, -":label".length) : element.id;
	};
	elements.sort((left, right) => {
		const leftOrder = zOrder.get(sourceIdForElement(left)) ?? Number.MAX_SAFE_INTEGER;
		const rightOrder = zOrder.get(sourceIdForElement(right)) ?? Number.MAX_SAFE_INTEGER;
		return leftOrder - rightOrder;
	});
	let previousIndex: string | null = null;
	for (const element of elements) {
		const index = generateKeyBetween(previousIndex, null);
		element.index = index;
		previousIndex = index;
	}
}

export function convertSceneToExcalidraw(scene: CanvasSpec): ExcalidrawScene & {
	files: Record<string, ExcalidrawBinaryFile>;
} {
	const sourceElements = applyLayerSemantics(scene);
	const { textElements, generatedLabelSourceIds } = synthesizeNodeLabels(sourceElements);
	const files: Record<string, ExcalidrawBinaryFile> = {};
	// Generated labels and logos sort with the scene element they belong to.
	const generatedSourceIds = new Map(generatedLabelSourceIds);
	const elements = buildElements(scene, sourceElements, textElements, files, generatedSourceIds);
	applyZOrder(scene, elements, generatedSourceIds);
	return {
		appState: {
			viewBackgroundColor: scene.backgroundColor,
			zoom: {
				value: initialZoomForScene(scene),
			},
		},
		elements,
		files,
	};
}

export function createExcalidrawFile(
	scene: ExcalidrawScene,
	options: { source?: string } = {},
): ExcalidrawFile {
	return {
		type: "excalidraw",
		version: 2,
		source: options.source ?? DEFAULT_EXCALIDRAW_EXPORT_SOURCE,
		elements: scene.elements,
		appState: scene.appState,
		files: scene.files ?? {},
	};
}
