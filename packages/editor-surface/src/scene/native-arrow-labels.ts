import type { CanvasPoint } from "@sketchi/drawing";
import { lineLabelCenter, linePath, shareNearest } from "@sketchi/drawing/svg";
import { Predicate } from "effect";

import {
	angleOf,
	boundElementsOf,
	boxOf,
	changed,
	containerIdOf,
	type DrawingScene,
	elementById,
	isArrow,
	isText,
	localPointsOf,
	middleOfBox,
	numberOr,
	replaced,
	routeOf,
	type SceneElement,
	shifted,
} from "./scene-elements";

const SETTLED = 0.5;
const lineOf = (arrow: SceneElement) => ({
	angle: angleOf(arrow),
	height: numberOr(arrow["height"], 0),
	points: localPointsOf(arrow),
	roundness: Predicate.isObject(arrow["roundness"]) ? { type: 2 } : null,
	width: numberOr(arrow["width"], 0),
	x: numberOr(arrow["x"], 0),
	y: numberOr(arrow["y"], 0),
});

/** The point Excalidraw centres an arrow's own label on, whatever place the label itself stores. */
export function nativeLabelCenter(arrow: SceneElement, label: SceneElement): CanvasPoint {
	const position = label["labelPosition"];
	const [x, y] = lineLabelCenter(
		lineOf(arrow),
		Predicate.isNumber(position) && Number.isFinite(position) ? position : null,
	);
	return { x, y };
}

const slidingArrow = (scene: DrawingScene, label: SceneElement): SceneElement | undefined => {
	const arrow = elementById(scene, containerIdOf(label) ?? "");
	const slides = isText(label) && "labelPosition" in label;
	return slides && arrow && isArrow(arrow) && routeOf(arrow).length > 1 ? arrow : undefined;
};

/** Moves a label; one that Excalidraw slides along its arrow goes to the arrow's nearest point. */
export function movedLabel(
	scene: DrawingScene,
	label: SceneElement,
	delta: CanvasPoint,
): SceneElement {
	const arrow = slidingArrow(scene, label);
	if (!arrow) return shifted(label, delta);
	const { height, width, x, y } = boxOf(label);
	const wanted = middleOfBox({ height, width, x: x + delta.x, y: y + delta.y });
	const labelPosition = shareNearest(linePath(lineOf(arrow)), [wanted.x, wanted.y]);
	const center = nativeLabelCenter(arrow, { ...label, labelPosition });
	return changed(label, { labelPosition, x: center.x - width / 2, y: center.y - height / 2 });
}

/**
 * Reads arrow labels as whoever wrote them drew them. A label away from its `labelPosition` was
 * either bound by `withNativeArrowLabels` as Sketchi wrote the drawing, and goes back beside its
 * arrow, or left behind by Excalidraw, which does not store a label's new place when its arrow
 * moves, and goes where Excalidraw draws it.
 */
export function withReadArrowLabels(scene: DrawingScene, isFromSketchi: boolean): DrawingScene {
	const loosened = new Map<string, string>();
	const read = replaced(scene, (label) => {
		const arrow = slidingArrow(scene, label);
		if (!arrow) return label;
		const [from, to] = [middleOfBox(boxOf(label)), nativeLabelCenter(arrow, label)];
		if (Math.hypot(to.x - from.x, to.y - from.y) < SETTLED) return label;
		const { labelPosition, ...drawn } = label;
		if (isFromSketchi && label.id === `${arrow.id}:label` && Predicate.isNumber(labelPosition)) {
			loosened.set(arrow.id, label.id);
			return { ...drawn, id: label.id, type: label.type, autoResize: false, containerId: null };
		}
		return shifted(label, { x: to.x - from.x, y: to.y - from.y });
	});
	return replaced(read, (arrow) => {
		const labelId = loosened.get(arrow.id);
		if (labelId === undefined) return arrow;
		const listed = boundElementsOf(arrow).filter(({ id }) => id !== labelId);
		return { ...arrow, boundElements: listed.length === 0 ? null : listed };
	});
}
