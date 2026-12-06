import { type ExcalidrawElement, type ExcalidrawScene } from "./scene";
import {
	AXIS_ALIGNED_EPSILON,
	type AxisAlignedSegment,
	CANVAS_CROSSABLE_RENDERER_ROLES,
	isSharedBoundStem,
	segmentCrossesBoundsInterior,
	segmentsFromPoints,
	segmentsOverlapInterior,
} from "../index";
import {
	bindableShape,
	type BindingKey,
	elementBounds,
	type ElementBounds,
	finitePointTuple,
	numericValue,
	type RoutePoint,
	SHAPE_TYPES,
	TEXT_HORIZONTAL_PADDING,
	TEXT_VERTICAL_PADDING,
} from "./elements";
import {
	EXCALIDRAW_BINDING_GAP,
	EXCALIDRAW_ELBOW_DISTANCE,
	excalidrawFixedGlobalPoint,
	excalidrawKeepsElbowEnd,
	excalidrawOutlineDistance,
	excalidrawOutlineHit,
	type FocusBinding,
	isExcalidrawBindableType,
	type Point,
} from "./excalidraw-binding";
import { elbowFixedPointAt } from "./route-folds";

export interface ExcalidrawSceneValidationIssue {
	code:
		| "arrow-endpoint-off-shape"
		| "empty-scene"
		| "invalid-elbow-binding"
		| "arrow-segment-through-node"
		| "missing-image-file"
		| "missing-arrow-binding"
		| "missing-bound-arrow"
		| "missing-container"
		| "overlapping-arrow-segment"
		| "text-overflow";
	elementId?: string;
	message: string;
}

export interface ExcalidrawSceneValidationResult {
	issues: ExcalidrawSceneValidationIssue[];
	ok: boolean;
}

function hasBoundElement(element: ExcalidrawElement, id: string, type: string): boolean {
	const boundElements = element.boundElements;
	if (!Array.isArray(boundElements)) {
		return false;
	}

	return boundElements.some((bound) => {
		if (!(bound && typeof bound === "object")) {
			return false;
		}
		return (bound as { id?: unknown }).id === id && (bound as { type?: unknown }).type === type;
	});
}

function bindingElementId(element: ExcalidrawElement, key: string): string | null {
	const binding = element[key];
	if (!(binding && typeof binding === "object")) {
		return null;
	}

	const elementId = (binding as { elementId?: unknown }).elementId;
	return typeof elementId === "string" ? elementId : null;
}

function bindingFixedPoint(element: ExcalidrawElement, key: BindingKey): [number, number] | null {
	const binding = element[key];
	if (!(binding && typeof binding === "object")) {
		return null;
	}

	return finitePointTuple((binding as { fixedPoint?: unknown }).fixedPoint);
}

interface ArrowSegment extends AxisAlignedSegment {
	arrowId: string;
	startBindingId: string | null;
	endBindingId: string | null;
	startCoordinate: number;
	endCoordinate: number;
	/** The whole route, in scene coordinates. */
	route: readonly { readonly x: number; readonly y: number }[];
}

function arrowSegments(element: ExcalidrawElement, points: readonly RoutePoint[]): ArrowSegment[] {
	const startBindingId = bindingElementId(element, "startBinding");
	const endBindingId = bindingElementId(element, "endBinding");
	return segmentsFromPoints(points).map((segment) => ({
		...segment,
		arrowId: element.id,
		startBindingId,
		endBindingId,
		startCoordinate:
			segment.orientation === "horizontal"
				? points[segment.segmentIndex]!.x
				: points[segment.segmentIndex]!.y,
		endCoordinate:
			segment.orientation === "horizontal"
				? points[segment.segmentIndex + 1]!.x
				: points[segment.segmentIndex + 1]!.y,
		route: points,
	}));
}

/**
 * Compare one shared endpoint run in native fixed-point coordinates. Only a
 * pair with that actual shared binding may use this readout; exact stored
 * geometry owns every unrelated comparison.
 */
function overlapRoute(
	element: ExcalidrawElement,
	key: BindingKey,
	elementsById: ReadonlyMap<string, ExcalidrawElement>,
): RoutePoint[] {
	const points = absoluteArrowPoints(element);
	if (element.elbowed !== true) return points;
	const index = key === "startBinding" ? 0 : points.length - 1;
	const step = key === "startBinding" ? 1 : -1;
	const point = points[index];
	const neighbour = points[index + step];
	const id = bindingElementId(element, key);
	const shape = id ? elementsById.get(id) : undefined;
	const target = bindableShape(shape);
	const fixedPoint = bindingFixedPoint(element, key);
	if (
		!point ||
		!neighbour ||
		!shape ||
		!target ||
		!fixedPoint ||
		!fixedPointResolvesToEndpoint(fixedPoint, point, shape)
	)
		return points;
	const [x, y] = excalidrawFixedGlobalPoint(target, elbowFixedPointAt(target, [point.x, point.y]));
	for (let at = index + step; at > 0 && at < points.length - 1; at += step) {
		const current = points[at]!;
		if (near(point.x, neighbour.x) && near(current.x, point.x)) points[at] = { ...current, x };
		else if (near(point.y, neighbour.y) && near(current.y, point.y)) points[at] = { ...current, y };
		else break;
	}
	points[index] = { x, y };
	return points;
}

/**
 * Whether two arrows' ends bound at one point of a shape coincide: across the
 * stem they leave or reach it by, and along it within the binding gap, which
 * puts an end that is not elbowed that much further out than an elbow end.
 */
function sameBoundEnd(
	a: { readonly x: number; readonly y: number },
	b: { readonly x: number; readonly y: number },
	orientation: AxisAlignedSegment["orientation"],
): boolean {
	const [along, across] =
		orientation === "horizontal" ? [a.x - b.x, a.y - b.y] : [a.y - b.y, a.x - b.x];
	return (
		Math.abs(across) <= AXIS_ALIGNED_EPSILON &&
		Math.abs(along) <= EXCALIDRAW_BINDING_GAP + AXIS_ALIGNED_EPSILON
	);
}

/** The common route from a bound source to the start of these runs. */
function sameTrunkPrefix(left: ArrowSegment, right: ArrowSegment): boolean {
	if (
		left.startBindingId === null ||
		left.startBindingId !== right.startBindingId ||
		left.segmentIndex !== right.segmentIndex
	)
		return false;
	for (let index = 0; index <= left.segmentIndex; index += 1) {
		const a = left.route[index];
		const b = right.route[index];
		if (!a || !b) return false;
		const first = left.route[1];
		const same =
			index === 0 && first
				? sameBoundEnd(
						a,
						b,
						Math.abs(first.x - a.x) > Math.abs(first.y - a.y) ? "horizontal" : "vertical",
					)
				: Math.abs(a.x - b.x) <= AXIS_ALIGNED_EPSILON &&
					Math.abs(a.y - b.y) <= AXIS_ALIGNED_EPSILON;
		if (!same) return false;
	}
	return true;
}

/** A common departure prefix continuing in the same direction is one trunk. */
function sharesTrunk(left: ArrowSegment, right: ArrowSegment): boolean {
	return (
		sameTrunkPrefix(left, right) &&
		Math.sign(left.endCoordinate - left.startCoordinate) ===
			Math.sign(right.endCoordinate - right.startCoordinate)
	);
}

/** A common binding alone cannot exempt unrelated portions of two routes. */
function sharesDirectedEndpoint(left: ArrowSegment, right: ArrowSegment): boolean {
	if (!isSharedBoundStem(left, right)) return false;
	const departure =
		left.isFirstSegment &&
		right.isFirstSegment &&
		left.startBindingId !== null &&
		left.startBindingId === right.startBindingId;
	const leftEndpoint = departure ? left.startCoordinate : left.endCoordinate;
	const rightEndpoint = departure ? right.startCoordinate : right.endCoordinate;
	return (
		Math.abs(leftEndpoint - rightEndpoint) <= EXCALIDRAW_BINDING_GAP + AXIS_ALIGNED_EPSILON &&
		Math.sign(left.endCoordinate - left.startCoordinate) ===
			Math.sign(right.endCoordinate - right.startCoordinate)
	);
}

/**
 * Arrows bound into one shape at one point may share their whole last straight stretch, as a Gantt
 * dependency that joins another's last run into their successor does: both segments lie on it and
 * head the same way.
 */
function sharesArrivalStem(left: ArrowSegment, right: ArrowSegment): boolean {
	const [leftEnd, rightEnd] = [left.route.at(-1), right.route.at(-1)];
	if (
		left.endBindingId === null ||
		left.endBindingId !== right.endBindingId ||
		!leftEnd ||
		!rightEnd ||
		!sameBoundEnd(leftEnd, rightEnd, left.orientation)
	)
		return false;
	const onStem = (segment: ArrowSegment) =>
		segment.route
			.slice(segment.segmentIndex)
			.every((point) =>
				segment.orientation === "horizontal"
					? Math.abs(point.y - segment.route[segment.segmentIndex]!.y) <= AXIS_ALIGNED_EPSILON
					: Math.abs(point.x - segment.route[segment.segmentIndex]!.x) <= AXIS_ALIGNED_EPSILON,
			);
	return (
		onStem(left) &&
		onStem(right) &&
		Math.sign(left.endCoordinate - left.startCoordinate) ===
			Math.sign(right.endCoordinate - right.startCoordinate)
	);
}

/** Native port equivalence can exempt only a common departure prefix or arrival stem. */
function sharesNativeBoundRun(
	left: ArrowSegment,
	right: ArrowSegment,
	elementsById: ReadonlyMap<string, ExcalidrawElement>,
): boolean {
	const leftArrow = elementsById.get(left.arrowId);
	const rightArrow = elementsById.get(right.arrowId);
	if (!leftArrow || !rightArrow) return false;
	for (const key of ["startBinding", "endBinding"] as const) {
		const id = bindingElementId(leftArrow, key);
		if (id === null || id !== bindingElementId(rightArrow, key)) continue;
		const a = arrowSegments(leftArrow, overlapRoute(leftArrow, key, elementsById)).find(
			(segment) => segment.segmentIndex === left.segmentIndex,
		);
		const b = arrowSegments(rightArrow, overlapRoute(rightArrow, key, elementsById)).find(
			(segment) => segment.segmentIndex === right.segmentIndex,
		);
		if (!a || !b) continue;
		if (
			key === "startBinding" &&
			sameTrunkPrefix(a, b) &&
			(!segmentsOverlapInterior(a, b) || sharesTrunk(a, b))
		)
			return true;
		if (key === "endBinding" && sharesArrivalStem(a, b)) return true;
	}
	return false;
}

function overlappingArrowSegments(
	elements: readonly ExcalidrawElement[],
	elementsById: ReadonlyMap<string, ExcalidrawElement>,
): ExcalidrawSceneValidationIssue[] {
	const segments = elements
		.filter(isConnector)
		.flatMap((element) => arrowSegments(element, absoluteArrowPoints(element)));
	const issues: ExcalidrawSceneValidationIssue[] = [];
	const seen = new Set<string>();

	for (let leftIndex = 0; leftIndex < segments.length; leftIndex += 1) {
		const left = segments[leftIndex];
		if (!left) {
			continue;
		}

		for (let rightIndex = leftIndex + 1; rightIndex < segments.length; rightIndex += 1) {
			const right = segments[rightIndex];
			if (!right) {
				continue;
			}

			if (
				left.arrowId === right.arrowId ||
				sharesDirectedEndpoint(left, right) ||
				sharesTrunk(left, right) ||
				sharesArrivalStem(left, right) ||
				!segmentsOverlapInterior(left, right) ||
				sharesNativeBoundRun(left, right, elementsById)
			) {
				continue;
			}

			const key = [
				left.arrowId,
				String(left.segmentIndex),
				right.arrowId,
				String(right.segmentIndex),
			]
				.sort()
				.join(":");
			if (seen.has(key)) {
				continue;
			}

			seen.add(key);
			issues.push({
				code: "overlapping-arrow-segment",
				elementId: left.arrowId,
				message: `Arrow "${left.arrowId}" overlaps arrow "${right.arrowId}".`,
			});
		}
	}

	return issues;
}

/** A part of a hand-drawn icon: drawing, never a connector or a shape to bind or avoid. */
function isIconPart(element: ExcalidrawElement): boolean {
	const customData = element.customData;
	return (
		customData !== null &&
		typeof customData === "object" &&
		(customData as Record<string, unknown>)["sketchiIconPart"] !== undefined
	);
}

function isConnector(element: ExcalidrawElement): boolean {
	return element.type === "arrow" && !isIconPart(element);
}

function isBindableShape(element: ExcalidrawElement): boolean {
	if (isIconPart(element)) return false;
	if (SHAPE_TYPES.has(element.type) || element.type === "frame") return true;
	const customData = element.customData;
	return (
		element.type === "line" &&
		customData !== null &&
		typeof customData === "object" &&
		(customData as Record<string, unknown>)["sketchiShape"] === "polygon"
	);
}

function arrowSegmentsThroughShapes(
	elements: readonly ExcalidrawElement[],
): ExcalidrawSceneValidationIssue[] {
	const segments = elements
		.filter(isConnector)
		.flatMap((element) => arrowSegments(element, absoluteArrowPoints(element)));
	const shapes = elements.filter(isBindableShape);
	const boundsById = new Map(elements.map((element) => [element.id, elementBounds(element)]));
	const order = new Map(elements.map((element, index) => [element.id, index]));
	const frameOf = new Map(
		elements.flatMap((element) =>
			typeof element.frameId === "string" ? [[element.id, element.frameId] as const] : [],
		),
	);
	const issues: ExcalidrawSceneValidationIssue[] = [];
	const seen = new Set<string>();

	for (const segment of segments) {
		// Shapes holding an end of this arrow, such as the card its button sits in.
		const holders = shapes.filter((shape) => holdsBoundEnd(shape, segment, boundsById));
		for (const shape of shapes) {
			if (
				isSequenceStructureShape(shape) ||
				hiddenUnder(shape, holders, boundsById, order) ||
				shape.id === segment.startBindingId ||
				shape.id === segment.endBindingId ||
				containsArrowEnd(shape, segment, frameOf) ||
				holdsBoundEnd(shape, segment, boundsById)
			) {
				continue;
			}

			const bounds = elementBounds(shape);
			if (!bounds || !segmentCrossesBoundsInterior(segment, bounds)) {
				continue;
			}

			const key = `${segment.arrowId}:${segment.segmentIndex}:${shape.id}`;
			if (seen.has(key)) {
				continue;
			}

			seen.add(key);
			issues.push({
				code: "arrow-segment-through-node",
				elementId: segment.arrowId,
				message: `Arrow "${segment.arrowId}" passes through shape "${shape.id}".`,
			});
		}
	}

	return issues;
}

/**
 * A frame holds an arrow that belongs to it or is bound to one of its children:
 * that arrow has to cross into the frame. Every other frame stays an obstacle.
 */
function containsArrowEnd(
	shape: ExcalidrawElement,
	segment: ArrowSegment,
	frameOf: ReadonlyMap<string, string>,
): boolean {
	return (
		shape.type === "frame" &&
		[segment.arrowId, segment.startBindingId, segment.endBindingId].some(
			(id) => id !== null && frameOf.get(id) === shape.id,
		)
	);
}

/**
 * A shape around the one an arrow binds to, such as the card a button sits
 * in, has to be crossed on the way out; every other shape stays an obstacle.
 */
function holdsBoundEnd(
	shape: ExcalidrawElement,
	segment: ArrowSegment,
	boundsById: ReadonlyMap<string, ElementBounds | null>,
): boolean {
	const outer = boundsById.get(shape.id);
	if (!outer) return false;
	return [segment.startBindingId, segment.endBindingId].some((id) => {
		const inner = id === null ? undefined : boundsById.get(id);
		return (
			inner !== undefined &&
			inner !== null &&
			id !== shape.id &&
			inner.x >= outer.x &&
			inner.y >= outer.y &&
			inner.x + inner.width <= outer.x + outer.width &&
			inner.y + inner.height <= outer.y + outer.height
		);
	});
}

/**
 * A shape drawn under one that holds the arrow's end and covers it, as a
 * modal's backdrop covers the screen beneath, is hidden from the arrow. Only a
 * filled shape covers anything: a frame or a transparent box hides nothing.
 */
function hiddenUnder(
	shape: ExcalidrawElement,
	holders: readonly ExcalidrawElement[],
	boundsById: ReadonlyMap<string, ElementBounds | null>,
	order: ReadonlyMap<string, number>,
): boolean {
	const inner = boundsById.get(shape.id);
	if (!inner) return false;
	return holders.some((holder) => {
		const outer = boundsById.get(holder.id);
		return (
			holder.id !== shape.id &&
			masks(holder) &&
			outer !== undefined &&
			outer !== null &&
			(order.get(holder.id) ?? 0) > (order.get(shape.id) ?? 0) &&
			inner.x >= outer.x &&
			inner.y >= outer.y &&
			inner.x + inner.width <= outer.x + outer.width &&
			inner.y + inner.height <= outer.y + outer.height
		);
	});
}

/** Whether a shape paints over what lies beneath it. */
function masks(element: ExcalidrawElement): boolean {
	return (
		element.type !== "frame" &&
		typeof element.backgroundColor === "string" &&
		element.backgroundColor !== "transparent" &&
		(typeof element.opacity !== "number" || element.opacity > 0)
	);
}

/** Messages may cross other participants' lifelines and activation bars. */
function isSequenceStructureShape(element: ExcalidrawElement): boolean {
	const customData = element.customData;
	if (customData === null || typeof customData !== "object") return false;
	const role = (customData as Record<string, unknown>)["sketchiRendererRole"];
	return CANVAS_CROSSABLE_RENDERER_ROLES.some((candidate) => candidate === role);
}

function arrowEndpoint(element: ExcalidrawElement, key: BindingKey) {
	const x = numericValue(element.x) ?? 0;
	const y = numericValue(element.y) ?? 0;
	const points = Array.isArray(element.points)
		? element.points
				.map(finitePointTuple)
				.filter((point): point is [number, number] => Boolean(point))
		: [];
	const point = key === "startBinding" ? points[0] : points[points.length - 1];

	return point ? { x: x + point[0], y: y + point[1] } : null;
}

function between(value: number, min: number, max: number): boolean {
	return value >= min - AXIS_ALIGNED_EPSILON && value <= max + AXIS_ALIGNED_EPSILON;
}

function near(value: number, target: number): boolean {
	return Math.abs(value - target) <= AXIS_ALIGNED_EPSILON;
}

function bindingFocus(element: ExcalidrawElement, key: BindingKey): FocusBinding | null {
	const binding = element[key];
	if (!(binding && typeof binding === "object")) return null;
	const focus = numericValue((binding as { focus?: unknown }).focus);
	const gap = numericValue((binding as { gap?: unknown }).gap);
	return focus === null || gap === null ? null : { focus, gap };
}

/** Within this of its binding's reach, a bound end reads as meeting its shape. */
const REACH_TOLERANCE = 0.05;

/**
 * Whether a bound end meets its shape. It must lie outside the outline Excalidraw
 * draws and no farther out than the binding reaches: its gap for an arrow that
 * is not elbowed, the outline itself for an elbow end (or the distance
 * Excalidraw re-places one at). A native two-point arrow updates both ends
 * against their previous neighbours in one step, so a valid edit need not be
 * a placement fixed point. Generated first-touch stability belongs to the
 * native edit tests; replaying placement here rejects valid native drawings.
 * A shape Excalidraw cannot bind keeps any end on its box.
 */
function endpointMeetsShape(
	element: ExcalidrawElement,
	key: BindingKey,
	shape: ExcalidrawElement,
	endpoint: { x: number; y: number },
): boolean {
	const target = bindableShape(shape);
	const point: Point = [endpoint.x, endpoint.y];
	if (!target || !isExcalidrawBindableType(target.type)) {
		return target !== undefined && pointOnBox(endpoint, target);
	}
	const elbowed = element.elbowed === true;
	const binding = bindingFocus(element, key);
	const offset = excalidrawOutlineDistance(target, point);
	if (offset === null || offset < -REACH_TOLERANCE) {
		return false;
	}
	if (elbowed) {
		const fixedPoint = bindingFixedPoint(element, key);
		return (
			offset <= EXCALIDRAW_ELBOW_DISTANCE + REACH_TOLERANCE &&
			fixedPoint !== null &&
			excalidrawKeepsElbowEnd(target, excalidrawFixedGlobalPoint(target, fixedPoint))
		);
	}
	// Native focus bindings have at least a one-pixel gap. A zero gap places
	// the end on the focus point inside the shape, even if stored on its edge.
	if (!binding || binding.gap < EXCALIDRAW_BINDING_GAP) return false;
	// Native intersection expands a sharp rectangle by gap on each axis;
	// its square corners are farther than gap in Euclidean distance. Read the
	// actual expanded outline, rather than loosening the distance tolerance.
	const center: Point = [target.x + target.width / 2, target.y + target.height / 2];
	const outer = excalidrawOutlineHit(target, center, point, binding.gap);
	return (
		outer !== null &&
		Math.hypot(point[0] - center[0], point[1] - center[1]) <=
			Math.hypot(outer[0] - center[0], outer[1] - center[1]) + REACH_TOLERANCE
	);
}

function pointOnBox(point: { x: number; y: number }, bounds: ElementBounds): boolean {
	const onVerticalSide =
		(near(point.x, bounds.x) || near(point.x, bounds.x + bounds.width)) &&
		between(point.y, bounds.y, bounds.y + bounds.height);
	const onHorizontalSide =
		(near(point.y, bounds.y) || near(point.y, bounds.y + bounds.height)) &&
		between(point.x, bounds.x, bounds.x + bounds.width);
	return onVerticalSide || onHorizontalSide;
}

/** Compare the endpoint and its metadata through native fixed-point normalization. */
function fixedPointResolvesToEndpoint(
	fixedPoint: [number, number],
	point: { x: number; y: number },
	shape: ExcalidrawElement,
): boolean {
	const target = bindableShape(shape);
	if (!target) return false;
	const actual = excalidrawFixedGlobalPoint(target, elbowFixedPointAt(target, [point.x, point.y]));
	const expected = excalidrawFixedGlobalPoint(target, fixedPoint);
	return near(actual[0], expected[0]) && near(actual[1], expected[1]);
}

function absoluteArrowPoints(element: ExcalidrawElement): { x: number; y: number }[] {
	const x = numericValue(element.x) ?? 0;
	const y = numericValue(element.y) ?? 0;
	return Array.isArray(element.points)
		? element.points
				.map(finitePointTuple)
				.filter((point): point is [number, number] => point !== null)
				.map(([px, py]) => ({ x: x + px, y: y + py }))
		: [];
}

export function validateExcalidrawScene(scene: ExcalidrawScene): ExcalidrawSceneValidationResult {
	const issues: ExcalidrawSceneValidationIssue[] = [];
	const elementsById = new Map(scene.elements.map((element) => [element.id, element]));
	const shapeIds = new Set(scene.elements.filter(isBindableShape).map((element) => element.id));

	if (scene.elements.length === 0) {
		issues.push({
			code: "empty-scene",
			message: "Excalidraw scene must contain at least one shape.",
		});
	}

	for (const element of scene.elements) {
		if (
			element.type === "image" &&
			(typeof element.fileId !== "string" ||
				!scene.files ||
				!Object.hasOwn(scene.files, element.fileId))
		) {
			issues.push({
				code: "missing-image-file",
				elementId: element.id,
				message: `Image "${element.id}" references a file missing from the scene.`,
			});
		}

		if (isConnector(element)) {
			const isElbowed = element.elbowed === true;

			if (isElbowed && element.fixedSegments !== null && !Array.isArray(element.fixedSegments)) {
				issues.push({
					code: "invalid-elbow-binding",
					elementId: element.id,
					message: `Elbow arrow "${element.id}" is missing fixedSegments metadata.`,
				});
			}

			for (const bindingKey of ["startBinding", "endBinding"] as const) {
				if (element[bindingKey] === null || element[bindingKey] === undefined) {
					continue;
				}
				const shapeId = bindingElementId(element, bindingKey);
				if (!(shapeId && shapeIds.has(shapeId))) {
					issues.push({
						code: "missing-arrow-binding",
						elementId: element.id,
						message: `Arrow "${element.id}" has invalid ${bindingKey}.`,
					});
					continue;
				}

				const shape = elementsById.get(shapeId);
				if (shape && !hasBoundElement(shape, element.id, "arrow")) {
					issues.push({
						code: "missing-bound-arrow",
						elementId: shape.id,
						message: `Shape "${shape.id}" does not include bound arrow "${element.id}".`,
					});
				}

				const endpoint = arrowEndpoint(element, bindingKey);
				if (shape && endpoint && !endpointMeetsShape(element, bindingKey, shape, endpoint)) {
					issues.push({
						code: "arrow-endpoint-off-shape",
						elementId: element.id,
						message: `Arrow "${element.id}" ${bindingKey} endpoint does not meet "${shape.id}" with a valid binding.`,
					});
				}

				if (shape && endpoint && isElbowed) {
					const fixedPoint = bindingFixedPoint(element, bindingKey);
					if (!fixedPoint || !fixedPointResolvesToEndpoint(fixedPoint, endpoint, shape)) {
						issues.push({
							code: "invalid-elbow-binding",
							elementId: element.id,
							message: `Elbow arrow "${element.id}" has invalid ${bindingKey} fixedPoint metadata.`,
						});
					}
				}
			}
		}

		if (element.type === "text") {
			const containerId = element.containerId;
			if (typeof containerId !== "string") {
				continue;
			}

			const container = elementsById.get(containerId);
			if (!container) {
				issues.push({
					code: "missing-container",
					elementId: element.id,
					message: `Text "${element.id}" references missing container "${containerId}".`,
				});
				continue;
			}

			// A label box may reach into the fontSize/2 canvas padding on each side
			// (see boundLabelWidth) without its glyphs leaving the container.
			const textWidth =
				(typeof element.width === "number" ? element.width : 0) -
				(typeof element.fontSize === "number" ? element.fontSize : 0);
			const textHeightValue = typeof element.height === "number" ? element.height : 0;
			const containerWidth = typeof container.width === "number" ? container.width : 0;
			const containerHeight = typeof container.height === "number" ? container.height : 0;

			if (
				isBindableShape(container) &&
				(textWidth + TEXT_HORIZONTAL_PADDING > containerWidth ||
					textHeightValue + TEXT_VERTICAL_PADDING > containerHeight)
			) {
				issues.push({
					code: "text-overflow",
					elementId: element.id,
					message: `Text "${element.id}" does not fit inside "${containerId}".`,
				});
			}
		}
	}

	issues.push(...arrowSegmentsThroughShapes(scene.elements));
	issues.push(...overlappingArrowSegments(scene.elements, elementsById));

	return {
		ok: issues.length === 0,
		issues,
	};
}
