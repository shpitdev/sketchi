import type { CanvasPoint } from "@sketchi/drawing";

import {
	angleOf,
	type Box,
	boxOf,
	customShapeOf,
	type DrawingScene,
	drawnBoxOf,
	elementById,
	groupIdsOf,
	isArrow,
	isBindable,
	isBox,
	isFrame,
	isLine,
	isLocked,
	isText,
	labelOf,
	middleOfBox,
	NODE_PART_GROUP,
	ownerOf,
	routeOf,
	type SceneElement,
	turned,
	unionOf,
} from "./scene-elements";

export const contentBox = ({ elements }: DrawingScene) => unionOf(elements.map(drawnBoxOf));

const contains = (box: Box, { x, y }: CanvasPoint, reach = 0) =>
	x >= box.x - reach &&
	x <= box.x + box.width + reach &&
	y >= box.y - reach &&
	y <= box.y + box.height + reach;

const encloses = (outer: Box, inner: Box) =>
	contains(outer, inner) &&
	contains(outer, { x: inner.x + inner.width, y: inner.y + inner.height });

function covers(element: SceneElement, point: CanvasPoint, reach = 0): boolean {
	const box = boxOf(element);
	return contains(box, turned(point, middleOfBox(box), -angleOf(element)), reach);
}

function distanceToRoute(points: readonly CanvasPoint[], { x, y }: CanvasPoint): number {
	let least = Infinity;
	for (const [index, to] of points.slice(1).entries()) {
		const from = points[index]!;
		const [dx, dy] = [to.x - from.x, to.y - from.y];
		const share = ((x - from.x) * dx + (y - from.y) * dy) / (dx * dx + dy * dy || 1);
		const along = Math.min(1, Math.max(0, share));
		least = Math.min(least, Math.hypot(x - from.x - dx * along, y - from.y - dy * along));
	}
	return least;
}

/** Elements a person can select, front to back; labels, logos and outlines belong to their shape. */
export const selectable = (scene: DrawingScene): SceneElement[] =>
	scene.elements.filter((element) => ownerOf(scene, element) === undefined).toReversed();

/** What pointing, sweeping and Select all reach: Excalidraw also leaves locked backdrops alone. */
export const reachable = (scene: DrawingScene): SceneElement[] =>
	selectable(scene).filter((element) => !isLocked(element));

export const bindableAt = (
	scene: DrawingScene,
	point: CanvasPoint,
	reach = 0,
): string | undefined => {
	const under = reachable(scene).filter(
		(element) => isBindable(element) && covers(element, point, reach),
	);
	return (under.find((element) => !isFrame(element)) ?? under[0])?.id;
};

export interface Hit {
	readonly id: string;
	readonly labelId?: string;
}

const isPolygon = (element: SceneElement) => customShapeOf(element) === "polygon";
const isStroke = (element: SceneElement) =>
	isArrow(element) || (isLine(element) && !isPolygon(element)) || element.type === "freedraw";

/** Unknown elements are selectable by their box, so they can be moved or removed like any other. */
const isSolid = (element: SceneElement) =>
	isBox(element) ||
	isText(element) ||
	isPolygon(element) ||
	!(isStroke(element) || isFrame(element));

export function hitAt(scene: DrawingScene, point: CanvasPoint, reach: number): Hit | undefined {
	const elements = reachable(scene);
	const solid = elements.find((element) => isSolid(element) && covers(element, point));
	if (solid) return { id: solid.id };
	const strokes = elements.filter(isStroke);
	for (const { id } of strokes) {
		const label = labelOf(scene, id);
		if (label && covers(label, point, reach / 2)) return { id, labelId: label.id };
	}
	const near = strokes
		.map((element) => ({ gap: distanceToRoute(routeOf(element), point), id: element.id }))
		.filter(({ gap }) => gap <= reach)
		.toSorted((a, b) => a.gap - b.gap)[0];
	if (near) return { id: near.id };
	const frame = elements.find((element) => isFrame(element) && covers(element, point));
	return frame && { id: frame.id };
}

export const enclosedBy = (scene: DrawingScene, box: Box): string[] =>
	reachable(scene)
		.filter((element) => encloses(box, drawnBoxOf(element)))
		.map(({ id }) => id);

/** Everything unlocked in the element's outermost group, or the element alone. */
export function groupOf(scene: DrawingScene, id: string): string[] {
	const element = elementById(scene, id);
	const group = element && groupIdsOf(element).findLast((name) => !NODE_PART_GROUP.test(name));
	if (group === undefined) return [id];
	return reachable(scene)
		.filter((other) => groupIdsOf(other).includes(group))
		.map((other) => other.id);
}
