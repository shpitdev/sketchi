import { canvasShapeOutline, isCanvasComposedShape } from "@sketchi/drawing";
import { createRouteRelease, routeEntersShape, routeReleased } from "@sketchi/drawing/excalidraw";

export type Point = [number, number];

interface EditorBinding {
	readonly elementId: string;
	readonly fixedPoint?: Point | null;
	readonly focus: number;
	readonly gap: number;
}

export interface EditorElement {
	readonly id: string;
	readonly type: string;
	x: number;
	y: number;
	width: number;
	height: number;
	angle: number;
	points?: Point[];
	startBinding?: EditorBinding | null;
	endBinding?: EditorBinding | null;
	boundElements?: { id: string; type: string }[] | null;
	groupIds: string[];
	frameId?: string | null;
	containerId?: string | null;
	customData?: Record<string, unknown>;
	elbowed?: boolean;
	fixedSegments?: readonly unknown[] | null;
	isDeleted: boolean;
	roundness: { type: number; value?: number } | null;
	version: number;
}

export interface EditorScene {
	destroy(): void;
	replaceAllElements(elements: readonly EditorElement[]): void;
	getElementsIncludingDeleted(): readonly EditorElement[];
	getNonDeletedElements(): readonly EditorElement[];
	getNonDeletedElementsMap(): Map<string, EditorElement>;
	getElementsMapIncludingDeleted(): Map<string, EditorElement>;
}

export interface ExcalidrawEditor {
	Scene_default: new () => EditorScene;
	dragSelectedElements(
		pointerDownState: { originalElements: Map<string, EditorElement> },
		selected: readonly EditorElement[],
		offset: { x: number; y: number },
		scene: EditorScene,
		snapOffset: { x: number; y: number },
		gridSize: number | null,
	): void;
	isBindableElement(element: EditorElement): boolean;
	LinearElementEditor: {
		getPointsGlobalCoordinates(
			element: EditorElement,
			elementsMap: Map<string, EditorElement>,
		): Point[];
	};
	mutateElement(
		element: EditorElement,
		updates: {
			points?: Point[];
			startBinding?: EditorBinding | null;
			endBinding?: EditorBinding | null;
		},
	): EditorElement;
	restoreElements(
		elements: readonly unknown[],
		local: null,
		options: { refreshDimensions: boolean; repairBindings: boolean },
	): EditorElement[];
	setCustomTextMetricsProvider(provider: {
		getLineWidth(text: string, font: string): number;
	}): void;
	transformElements(
		originalElements: Map<string, EditorElement>,
		handle: string,
		selected: readonly EditorElement[],
		elementsMap: Map<string, EditorElement>,
		scene: EditorScene,
		rotateWithDiscreteAngle: boolean,
		resizeFromCenter: boolean,
		maintainAspectRatio: boolean,
		pointerX: number,
		pointerY: number,
		centerX: number,
		centerY: number,
	): boolean;
	updateBoundElements(element: EditorElement, elementsMap: Map<string, EditorElement>): void;
}

const FIXED_BINDING_DISTANCE = 5;
/**
 * How far inside a rounded corner Excalidraw may leave an end: its curve
 * intersection finds one root, sometimes where the line leaves the corner, and
 * then drops the end on the focus point just inside it.
 */
const CORNER_SOLVE_SLACK = 1.5;
const FLOAT_PRECISION = 1e-9;
const OUTLINE_SLACK = 0.05;

export const DRAG_OFFSETS: readonly Point[] = [
	[48, 0],
	[0, 36],
	[-52, 0],
	[0, -44],
	[64, 40],
	[-70, -30],
	[180, 140],
];

export const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export const isBoundArrow = (element: EditorElement) =>
	element.type === "arrow" &&
	!element.isDeleted &&
	Boolean(element.startBinding || element.endBinding);

const keptAsDrawn = (arrow: EditorElement) =>
	arrow.elbowed
		? (arrow.fixedSegments?.length ?? 0) > 0
		: (arrow.points?.length ?? 0) > 2 && arrow.roundness === null;

export const isCurved = (arrow: EditorElement) =>
	!arrow.elbowed && arrow.roundness !== null && (arrow.points?.length ?? 0) > 2;

/** Mirrors Excalidraw's adaptive and proportional corner radius. */
function cornerRadius(shape: EditorElement): number {
	const size = Math.min(shape.width, shape.height);
	const roundness = shape.roundness;
	if (roundness?.type === 1 || roundness?.type === 2) return size * 0.25;
	if (roundness?.type === 3) {
		const fixed = roundness.value ?? 32;
		return size <= fixed / 0.25 ? size * 0.25 : fixed;
	}
	return 0;
}

/** Mirrors the outline Excalidraw draws; a diamond's corners sit a pixel past the box's middle. */
function drawnOutline(shape: EditorElement): Point[] {
	const { x, y, width: w, height: h } = shape;
	if (shape.type === "ellipse") {
		return Array.from({ length: 721 }, (_, step) => {
			const angle = (step / 720) * 2 * Math.PI;
			return [x + w / 2 + (w / 2) * Math.cos(angle), y + h / 2 + (h / 2) * Math.sin(angle)];
		});
	}
	if (shape.type === "diamond") {
		const topX = x + Math.floor(w / 2) + 1;
		const sideY = y + Math.floor(h / 2) + 1;
		return [
			[topX, y],
			[x + w, sideY],
			[topX, y + h],
			[x, sideY],
			[topX, y],
		];
	}
	const r = cornerRadius(shape);
	const corner = (from: Point, at: Point, to: Point): Point[] =>
		Array.from({ length: 33 }, (_, step) => {
			const t = step / 32;
			return [
				(1 - t) ** 2 * from[0] + 2 * (1 - t) * t * at[0] + t ** 2 * to[0],
				(1 - t) ** 2 * from[1] + 2 * (1 - t) * t * at[1] + t ** 2 * to[1],
			];
		});
	return [
		...corner([x, y + r], [x, y], [x + r, y]),
		...corner([x + w - r, y], [x + w, y], [x + w, y + r]),
		...corner([x + w, y + h - r], [x + w, y + h], [x + w - r, y + h]),
		...corner([x + r, y + h], [x, y + h], [x, y + h - r]),
		[x, y + r],
	];
}

function signedDistance(point: Point, outline: readonly Point[]): number {
	let nearest = Infinity;
	let inside = false;
	for (let index = 1; index < outline.length; index += 1) {
		const [from, to] = [outline[index - 1]!, outline[index]!];
		const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
		const t = Math.max(
			0,
			Math.min(
				1,
				((point[0] - from[0]) * dx + (point[1] - from[1]) * dy) / (dx * dx + dy * dy || 1),
			),
		);
		nearest = Math.min(
			nearest,
			Math.hypot(point[0] - from[0] - t * dx, point[1] - from[1] - t * dy),
		);
		// A ray just off the point's height never runs through a vertex.
		const rayY = point[1] + 1e-7;
		if (from[1] > rayY !== to[1] > rayY && point[0] < from[0] + ((rayY - from[1]) * dx) / dy)
			inside = !inside;
	}
	return inside ? -nearest : nearest;
}

function inRoundedCorner(point: Point, shape: EditorElement, pad: number): boolean {
	const radius = shape.type === "rectangle" ? cornerRadius(shape) : 0;
	if (radius === 0) return false;
	const reach = radius + pad;
	const nearX = point[0] < shape.x + reach || point[0] > shape.x + shape.width - reach;
	const nearY = point[1] < shape.y + reach || point[1] > shape.y + shape.height - reach;
	return nearX && nearY;
}

const within = (point: Point, shape: EditorElement, pad: number) =>
	point[0] > shape.x - pad &&
	point[0] < shape.x + shape.width + pad &&
	point[1] > shape.y - pad &&
	point[1] < shape.y + shape.height + pad;

const overlap = (a: EditorElement, b: EditorElement, pad: number) =>
	a.x - pad < b.x + b.width &&
	b.x - pad < a.x + a.width &&
	a.y - pad < b.y + b.height &&
	b.y - pad < a.y + a.height;

function clickSelection(scene: EditorScene, shape: EditorElement): EditorElement[] {
	const group = shape.groupIds.at(-1);
	return group
		? scene.getNonDeletedElements().filter((element) => element.groupIds.includes(group))
		: [shape];
}

const originals = (scene: EditorScene) =>
	new Map(scene.getNonDeletedElements().map((element) => [element.id, structuredClone(element)]));

export interface EndReading {
	readonly arrow: EditorElement;
	readonly key: "startBinding" | "endBinding";
	readonly shapeId: string;
	readonly shape: EditorElement | undefined;
	readonly listed: boolean;
	readonly crowded: boolean;
	readonly off: number;
	readonly slack: number;
	readonly reach: number;
	readonly drawnOff: number | undefined;
}

export const endInside = (end: EndReading) =>
	!end.crowded &&
	(end.off < -end.slack || (end.drawnOff !== undefined && end.drawnOff <= -OUTLINE_SLACK));

export const endDetached = (end: EndReading) =>
	!end.shape || !end.listed || (!end.crowded && end.off > end.reach + OUTLINE_SLACK);

export function createEditSession(editor: ExcalidrawEditor) {
	// Text measurement only places labels; any monospace stand-in leaves arrows alone.
	editor.setCustomTextMetricsProvider({
		getLineWidth: (text, font) => text.length * (Number.parseFloat(font) || 16) * 0.55,
	});
	const releases = new WeakMap<EditorScene, ReturnType<typeof createRouteRelease>>();

	const absolute = (arrow: EditorElement): Point[] =>
		arrow.points?.length
			? editor.LinearElementEditor.getPointsGlobalCoordinates(arrow, new Map())
			: [];

	function ends(arrow: EditorElement): [Point, Point] {
		const points = absolute(arrow);
		return [points[0] ?? [arrow.x, arrow.y], points.at(-1) ?? [arrow.x, arrow.y]];
	}

	function change(scene: EditorScene, selected: readonly EditorElement[] = []): string[] {
		const release = releases.get(scene)!;
		const { elements, released } = release(
			scene.getElementsIncludingDeleted(),
			Object.fromEntries(selected.map((element) => [element.id, true as const])),
		);
		if (released.length === 0) return [];
		scene.replaceAllElements(elements);
		for (const arrow of released)
			routeReleased(
				(element, updates) => editor.mutateElement(element, updates),
				arrow as EditorElement & {
					points: Point[];
					startBinding: EditorBinding | null;
					endBinding: EditorBinding | null;
				},
				scene.getNonDeletedElementsMap(),
			);
		return released.map((arrow) => arrow.id);
	}

	function open(elements: readonly unknown[]): EditorScene {
		const scene = new editor.Scene_default();
		scene.replaceAllElements(
			editor.restoreElements(structuredClone(elements), null, {
				refreshDimensions: false,
				repairBindings: true,
			}),
		);
		releases.set(scene, createRouteRelease());
		change(scene);
		return scene;
	}

	/**
	 * Lets an opened scene go. Excalidraw maps every element id to its scene in a
	 * static map, so a scene that is never destroyed stays reachable after use.
	 */
	function close(scene: EditorScene) {
		releases.delete(scene);
		scene.destroy();
	}

	const boundShapes = (scene: EditorScene) =>
		scene
			.getNonDeletedElements()
			.filter(
				(element) =>
					editor.isBindableElement(element) &&
					element.boundElements?.some((bound) => bound.type === "arrow"),
			);

	/**
	 * Excalidraw re-places every arrow bound to a shape on its first touch, before anything moves.
	 */
	function touch(scene: EditorScene): string[] {
		for (const shape of boundShapes(scene)) {
			editor.updateBoundElements(shape, scene.getNonDeletedElementsMap());
		}
		return change(scene);
	}

	function drag(scene: EditorScene, shape: EditorElement, offset: Point): string[] {
		const steps = Math.max(1, Math.ceil(Math.hypot(offset[0], offset[1]) / 2));
		const pointerDownState = { originalElements: originals(scene) };
		const selected = clickSelection(scene, shape);
		const released: string[] = [];
		for (let step = 1; step <= steps; step += 1) {
			editor.dragSelectedElements(
				pointerDownState,
				selected,
				{ x: (offset[0] * step) / steps, y: (offset[1] * step) / steps },
				scene,
				{ x: 0, y: 0 },
				null,
			);
			released.push(...change(scene, selected));
		}
		return released;
	}

	function resize(scene: EditorScene, shape: EditorElement, handle: "nw" | "se", offset: Point) {
		const steps = Math.max(1, Math.ceil(Math.hypot(offset[0], offset[1]) / 2));
		const originalElements = originals(scene);
		const selected = clickSelection(scene, shape);
		const left = Math.min(...selected.map((element) => element.x));
		const top = Math.min(...selected.map((element) => element.y));
		const right = Math.max(...selected.map((element) => element.x + element.width));
		const bottom = Math.max(...selected.map((element) => element.y + element.height));
		const [cornerX, cornerY] = handle === "se" ? [right, bottom] : [left, top];
		for (let step = 1; step <= steps; step += 1) {
			editor.transformElements(
				originalElements,
				handle,
				selected,
				scene.getNonDeletedElementsMap(),
				scene,
				false,
				false,
				false,
				cornerX + (offset[0] * step) / steps,
				cornerY + (offset[1] * step) / steps,
				(left + right) / 2,
				(top + bottom) / 2,
			);
			change(scene, selected);
		}
	}

	const snapshot = (scene: EditorScene) =>
		new Map(
			scene
				.getNonDeletedElements()
				.filter(isBoundArrow)
				.map((arrow) => [arrow.id, ends(arrow)] as const),
		);

	function routesAndShapes(scene: EditorScene) {
		const elements = scene.getNonDeletedElementsMap();
		return new Map(
			scene
				.getNonDeletedElements()
				.filter(isBoundArrow)
				.map((arrow) => {
					const shapes = [arrow.startBinding, arrow.endBinding].map((binding) => {
						const shape = binding ? elements.get(binding.elementId) : undefined;
						return shape ? [shape.x, shape.y, shape.width, shape.height].join(",") : "";
					});
					return [arrow.id, { route: absolute(arrow), shapes: shapes.join("|") }] as const;
				}),
		);
	}

	function readEnds(
		scene: EditorScene,
		{
			grown = new Map(),
			which = () => true,
		}: {
			readonly grown?: ReadonlyMap<string, number>;
			readonly which?: (arrow: EditorElement) => boolean;
		} = {},
	): EndReading[] {
		const elements = scene.getNonDeletedElementsMap();
		const readings: EndReading[] = [];
		for (const arrow of scene.getNonDeletedElements().filter(isBoundArrow)) {
			if (!which(arrow)) continue;
			const points = absolute(arrow);
			for (const [key, end, neighbour] of [
				["startBinding", points[0]!, points[1]!],
				["endBinding", points[points.length - 1]!, points[points.length - 2]!],
			] as const) {
				const binding = arrow[key];
				if (!binding) continue;
				const shape = elements.get(binding.elementId);
				const reading = { arrow, key, shapeId: binding.elementId };
				if (!shape) {
					readings.push({
						...reading,
						shape,
						listed: false,
						crowded: false,
						off: Infinity,
						slack: 0,
						reach: 0,
						drawnOff: undefined,
					});
					continue;
				}
				if (!editor.isBindableElement(shape)) continue;
				const reach = arrow.elbowed
					? FIXED_BINDING_DISTANCE * (grown.get(shape.id) ?? 1)
					: binding.gap * Math.SQRT2;
				const other = elements.get(
					(key === "startBinding" ? arrow.endBinding : arrow.startBinding)?.elementId ?? "",
				);
				const composed = shape.customData?.["sketchiShape"];
				readings.push({
					...reading,
					shape,
					listed: shape.boundElements?.some((bound) => bound.id === arrow.id) ?? false,
					crowded:
						(isCurved(arrow) && within(neighbour, shape, reach)) ||
						(other !== undefined && other !== shape && overlap(shape, other, reach)),
					off: signedDistance(end, drawnOutline(shape)),
					slack: inRoundedCorner(end, shape, reach) ? CORNER_SOLVE_SLACK : OUTLINE_SLACK,
					reach,
					drawnOff:
						typeof composed === "string" && isCanvasComposedShape(composed) && shape.angle === 0
							? signedDistance(
									end,
									canvasShapeOutline({ ...shape, shape: composed }).map(({ x, y }): Point => [
										x,
										y,
									]),
								)
							: undefined,
				});
			}
		}
		return readings;
	}

	function routesThroughShapes(
		scene: EditorScene,
		which: (arrow: EditorElement) => boolean = keptAsDrawn,
	): [string, string][] {
		const elements = scene.getNonDeletedElementsMap();
		const through: [string, string][] = [];
		for (const arrow of scene.getNonDeletedElements().filter(isBoundArrow)) {
			if (!which(arrow)) continue;
			for (const end of ["start", "end"] as const) {
				const binding = end === "start" ? arrow.startBinding : arrow.endBinding;
				const shape = binding ? elements.get(binding.elementId) : undefined;
				if (shape && routeEntersShape(absolute(arrow), shape, end))
					through.push([arrow.id, shape.id]);
			}
		}
		return through;
	}

	/**
	 * Excalidraw reads an elbow end's fixed point at a side's middle as 0.5001 of the side, a
	 * ten-thousandth across.
	 */
	function keptWithin(
		arrow: EditorElement,
		key: "startBinding" | "endBinding",
		elements: Map<string, EditorElement>,
	): number {
		const binding = arrow[key];
		const shape = binding ? elements.get(binding.elementId) : undefined;
		const fixedPoint = arrow.elbowed ? binding?.fixedPoint : undefined;
		if (!shape || !fixedPoint) return FLOAT_PRECISION;
		const middle = (ratio: number, size: number) =>
			Math.abs(ratio - 0.5001) < 1e-9 ? 1e-4 * size : 0;
		return (
			FLOAT_PRECISION +
			Math.hypot(middle(fixedPoint[0], shape.width), middle(fixedPoint[1], shape.height))
		);
	}

	const routeKeptWithin = (arrow: EditorElement, elements: Map<string, EditorElement>) =>
		Math.max(
			keptWithin(arrow, "startBinding", elements),
			keptWithin(arrow, "endBinding", elements),
		);

	return {
		absolute,
		boundShapes,
		change,
		close,
		drag,
		editor,
		ends,
		keptWithin,
		open,
		readEnds,
		resize,
		routeKeptWithin,
		routesAndShapes,
		routesThroughShapes,
		snapshot,
		touch,
	};
}

export type EditSession = ReturnType<typeof createEditSession>;
