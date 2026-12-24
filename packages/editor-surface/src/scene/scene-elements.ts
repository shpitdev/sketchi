import {
	CANVAS_CROSSABLE_RENDERER_ROLES,
	type CanvasPoint,
	fnv1a32,
	isCanvasComposedShape,
	SKETCHI_DIAGRAM_PALETTE,
} from "@sketchi/drawing";
import { ExcalidrawElement } from "@sketchi/drawing/excalidraw";
import { Predicate, Schema } from "effect";

/** A stored Excalidraw drawing. Elements keep every field, including ones this editor does not know. */
export const DrawingScene = Schema.Struct({
	appState: Schema.Record(Schema.String, Schema.Unknown),
	elements: Schema.Array(ExcalidrawElement),
	files: Schema.Record(Schema.String, Schema.Unknown),
});
export interface DrawingScene extends Schema.Schema.Type<typeof DrawingScene> {}

export type SceneElement = ExcalidrawElement;

export interface Box {
	readonly height: number;
	readonly width: number;
	readonly x: number;
	readonly y: number;
}

const CONTAINERS = new Set(["rectangle", "ellipse", "diamond"]);
const SEQUENCE_ROLES = new Set(["sequence-activation", "sequence-lifeline"]);
const PARTICIPANT_PART = /:lifeline(?::activation:.+)?$/u;
const BOXES = new Set([...CONTAINERS, "image", "embeddable", "iframe"]);

export const numberOr = (value: unknown, fallback: number): number =>
	Predicate.isNumber(value) && Number.isFinite(value) ? value : fallback;

export const stringOr = (value: unknown, fallback: string): string =>
	Predicate.isString(value) ? value : fallback;

const idOrUndefined = (value: unknown): string | undefined =>
	Predicate.isString(value) && value !== "" ? value : undefined;

export const isContainer = ({ type }: SceneElement) => CONTAINERS.has(type);
export const isFrame = ({ type }: SceneElement) => type === "frame" || type === "magicframe";
export const isArrow = ({ type }: SceneElement) => type === "arrow";
export const isText = ({ type }: SceneElement) => type === "text";
export const isLine = ({ type }: SceneElement) => type === "line";
export const isBox = (element: SceneElement) => BOXES.has(element.type);
/** What an arrow can join. */
export const isBindable = (element: SceneElement) =>
	isBox(element) || isFrame(element) || customShapeOf(element) === "polygon";

export const angleOf = (element: SceneElement) => numberOr(element["angle"], 0);
export const frameIdOf = (element: SceneElement) => idOrUndefined(element["frameId"]);
export const containerIdOf = (element: SceneElement) => idOrUndefined(element["containerId"]);
export const isLocked = (element: SceneElement) => element["locked"] === true;

export const groupIdsOf = (element: SceneElement): readonly string[] => {
	const groups = element["groupIds"];
	return Array.isArray(groups) ? groups.filter(Predicate.isString) : [];
};

export const customDataOf = (element: SceneElement, key: string): unknown => {
	const data = element["customData"];
	return Predicate.isObject(data) ? data[key] : undefined;
};

/** The shape Sketchi drew as several elements, such as a cylinder. */
export const customShapeOf = (element: SceneElement) =>
	idOrUndefined(customDataOf(element, "sketchiShape"));
export const rendererRoleOf = (element: SceneElement) =>
	idOrUndefined(customDataOf(element, "sketchiRendererRole"));
export const isOnSequence = (element: SceneElement) =>
	SEQUENCE_ROLES.has(rendererRoleOf(element) ?? "");
export const isActivation = (element: SceneElement) =>
	rendererRoleOf(element) === "sequence-activation";
export const sequenceHeaderIdOf = (element: SceneElement) =>
	isOnSequence(element) && PARTICIPANT_PART.test(element.id)
		? element.id.replace(PARTICIPANT_PART, "")
		: undefined;
/** Shapes that connectors and their labels go around; a lifeline or a group's frame is not one. */
export const isObstacle = (element: SceneElement) =>
	isContainer(element) &&
	!CANVAS_CROSSABLE_RENDERER_ROLES.some((role) => role === rendererRoleOf(element));
export const isShapeStroke = (element: SceneElement) =>
	customDataOf(element, "sketchiShapeStroke") !== undefined;
export const isNodeIcon = (element: SceneElement) =>
	customDataOf(element, "sketchiNodeIcon") !== undefined;
const isGroupIcon = (element: SceneElement) =>
	customDataOf(element, "sketchiGroupIcon") !== undefined;

export const composedShapeOf = (element: SceneElement) => {
	const shape = customShapeOf(element);
	return shape !== undefined && isCanvasComposedShape(shape) ? shape : undefined;
};

/** Sketchi seeds an element from its id, so one it drew is told apart from one a person drew. */
export const isSketchiMade = (element: SceneElement) =>
	element["seed"] === fnv1a32(element.id, "seed");

export type LocalPoint = readonly [x: number, y: number];

export function localPointsOf(element: SceneElement): readonly LocalPoint[] {
	const points = element["points"];
	if (!Array.isArray(points)) return [];
	return points.flatMap((point: unknown): LocalPoint[] =>
		Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1])
			? [[point[0], point[1]]]
			: [],
	);
}

export function turned(point: CanvasPoint, middle: CanvasPoint, angle: number): CanvasPoint {
	if (angle === 0) return point;
	const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
	const [dx, dy] = [point.x - middle.x, point.y - middle.y];
	return { x: middle.x + dx * cos - dy * sin, y: middle.y + dx * sin + dy * cos };
}

export function unionOf(boxes: readonly Box[]): Box | undefined {
	const [first] = boxes;
	if (!first) return undefined;
	let [left, top, right, bottom] = [first.x, first.y, first.x, first.y];
	for (const box of boxes) {
		left = Math.min(left, box.x);
		top = Math.min(top, box.y);
		right = Math.max(right, box.x + box.width);
		bottom = Math.max(bottom, box.y + box.height);
	}
	return { x: left, y: top, width: right - left, height: bottom - top };
}

const boxAround = (points: readonly CanvasPoint[]) =>
	unionOf(points.map(({ x, y }) => ({ x, y, width: 0, height: 0 })));

export const middleOfBox = ({ height, width, x, y }: Box): CanvasPoint => ({
	x: x + width / 2,
	y: y + height / 2,
});

const cornersOf = ({ height, width, x, y }: Box): CanvasPoint[] => [
	{ x, y },
	{ x: x + width, y },
	{ x: x + width, y: y + height },
	{ x, y: y + height },
];

/** The element's own box, before it is turned. */
export function boxOf(element: SceneElement): Box {
	const [x, y] = [numberOr(element["x"], 0), numberOr(element["y"], 0)];
	const points = localPointsOf(element);
	const drawn = boxAround(points.map((point) => ({ x: x + point[0], y: y + point[1] })));
	if (drawn) return drawn;
	const [width, height] = [numberOr(element["width"], 0), numberOr(element["height"], 0)];
	return {
		x: Math.min(x, x + width),
		y: Math.min(y, y + height),
		width: Math.abs(width),
		height: Math.abs(height),
	};
}

/** The upright box that holds the element as it is drawn. */
export function drawnBoxOf(element: SceneElement): Box {
	const box = boxOf(element);
	const angle = angleOf(element);
	if (angle === 0) return box;
	const middle = middleOfBox(box);
	const points = localPointsOf(element).length > 0 ? routeOf(element) : undefined;
	return boxAround(points ?? cornersOf(box).map((corner) => turned(corner, middle, angle)))!;
}

/** The points of an arrow, line or stroke in scene coordinates, as they are drawn. */
export function routeOf(element: SceneElement): readonly CanvasPoint[] {
	const [x, y] = [numberOr(element["x"], 0), numberOr(element["y"], 0)];
	const points = localPointsOf(element).map((point) => ({ x: x + point[0], y: y + point[1] }));
	const angle = angleOf(element);
	if (angle === 0) return points;
	const middle = middleOfBox(boxOf(element));
	return points.map((point) => turned(point, middle, angle));
}

export type ArrowEnd = "end" | "start";
export const ARROW_ENDS = ["start", "end"] as const;
export type Binding = Readonly<Record<string, unknown>> & { readonly elementId: string };

const isBinding = (value: unknown): value is Binding =>
	Predicate.isObject(value) && Predicate.isString(value["elementId"]);

export function bindingOf(element: SceneElement, end: ArrowEnd): Binding | undefined {
	const binding = element[`${end}Binding`];
	return isBinding(binding) ? binding : undefined;
}

export const joinedShapes = (scene: DrawingScene, arrow: SceneElement): SceneElement[] =>
	ARROW_ENDS.flatMap((end) => elementById(scene, bindingOf(arrow, end)?.elementId ?? "") ?? []);

export interface BoundReference {
	readonly id: string;
	readonly type: string;
}

const isReference = (value: unknown): value is BoundReference =>
	Predicate.isObject(value) && Predicate.isString(value["id"]);

export function boundElementsOf(element: SceneElement): readonly BoundReference[] {
	const bound = element["boundElements"];
	return Array.isArray(bound) ? bound.filter(isReference) : [];
}

/** Applies a change the way Excalidraw records one, so it takes this copy over an older one. */
export function changed(
	element: SceneElement,
	fields: Readonly<Record<string, unknown>>,
): SceneElement {
	const version = numberOr(element["version"], 0) + 1;
	return {
		...element,
		...fields,
		version,
		versionNonce: fnv1a32(`${element.id}@${version}`, "seed"),
	};
}

const LABEL_SUFFIX = ":label";
export const NODE_PART_GROUP = /:(?:logo|shape)$/u;

interface SceneIndex {
	readonly byId: ReadonlyMap<string, SceneElement>;
	readonly labels: ReadonlyMap<string, SceneElement>;
	/** The element each label, logo or drawn stroke belongs to. */
	readonly owners: ReadonlyMap<string, string>;
}

function ownerIn(
	element: SceneElement,
	byId: ReadonlyMap<string, SceneElement>,
): string | undefined {
	if (isText(element)) {
		const containerId = containerIdOf(element);
		if (containerId !== undefined) return byId.has(containerId) ? containerId : undefined;
		if (!element.id.endsWith(LABEL_SUFFIX)) return undefined;
		const base = byId.get(element.id.slice(0, -LABEL_SUFFIX.length));
		return base && (isArrow(base) || isLine(base)) ? base.id : undefined;
	}
	if (isShapeStroke(element) || isNodeIcon(element) || isGroupIcon(element)) {
		const group = groupIdsOf(element).find((id) => NODE_PART_GROUP.test(id));
		const base = group?.replace(NODE_PART_GROUP, "");
		if (base !== undefined && base !== element.id && byId.has(base)) return base;
		const frameId = isGroupIcon(element) ? frameIdOf(element) : undefined;
		return frameId !== undefined && byId.has(frameId) ? frameId : undefined;
	}
	return undefined;
}

const indexes = new WeakMap<readonly SceneElement[], SceneIndex>();

function indexOf({ elements }: DrawingScene): SceneIndex {
	const known = indexes.get(elements);
	if (known) return known;
	const byId = new Map(elements.map((element) => [element.id, element]));
	const labels = new Map<string, SceneElement>();
	const owners = new Map<string, string>();
	for (const element of elements) {
		const owner = ownerIn(element, byId);
		if (owner === undefined) continue;
		owners.set(element.id, owner);
		if (isText(element) && !labels.has(owner)) labels.set(owner, element);
	}
	const index = { byId, labels, owners };
	indexes.set(elements, index);
	return index;
}

export const elementById = (scene: DrawingScene, id: string) => indexOf(scene).byId.get(id);
export const labelOf = (scene: DrawingScene, ownerId: string) => indexOf(scene).labels.get(ownerId);
export const ownerOf = (scene: DrawingScene, element: SceneElement) =>
	indexOf(scene).owners.get(element.id);

/** The widest group a person sees the element in; a shape's own logo or outline group is not one. */
export const outermostGroupOf = (scene: DrawingScene, element: SceneElement) =>
	groupIdsOf(element).findLast(
		(name) =>
			!NODE_PART_GROUP.test(name) ||
			elementById(scene, name.replace(NODE_PART_GROUP, "")) === undefined,
	);

/** Whether edits leave an element alone. A label, logo or outline goes by its shape's lock. */
export const isHeld = (scene: DrawingScene, element: SceneElement) =>
	isLocked(elementById(scene, ownerOf(scene, element) ?? element.id) ?? element);

/** Returns the same scene when nothing was replaced, so an edit without effect is not an edit. */
export function replaced(
	scene: DrawingScene,
	replace: (element: SceneElement) => SceneElement,
): DrawingScene {
	const elements = scene.elements.map(replace);
	return elements.every((element, index) => element === scene.elements[index])
		? scene
		: { ...scene, elements };
}

export const shifted = (element: SceneElement, { x, y }: CanvasPoint): SceneElement =>
	x === 0 && y === 0
		? element
		: changed(element, {
				x: numberOr(element["x"], 0) + x,
				y: numberOr(element["y"], 0) + y,
			});

/** The fields that place a route given in scene coordinates. */
export function routeFields(route: readonly CanvasPoint[]) {
	const [origin] = route;
	const { x, y } = origin ?? { x: 0, y: 0 };
	const { height, width } = boxAround(route) ?? { height: 0, width: 0 };
	return {
		angle: 0,
		height,
		points: route.map((point) => [point.x - x, point.y - y]),
		width,
		x,
		y,
	};
}

export const backgroundOf = ({ appState }: DrawingScene) =>
	stringOr(appState["viewBackgroundColor"], SKETCHI_DIAGRAM_PALETTE.card);
