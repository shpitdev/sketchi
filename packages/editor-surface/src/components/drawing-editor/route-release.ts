import {
	type ExcalidrawArrowElement,
	type OrderedExcalidrawElement,
} from "@excalidraw/excalidraw/element/types";
import { type ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { createRouteRelease, routeReleased } from "@sketchi/drawing/excalidraw";

export type MutateElement = typeof import("@excalidraw/excalidraw").mutateElement;

const isArrow = (
	element: OrderedExcalidrawElement,
): element is ExcalidrawArrowElement & OrderedExcalidrawElement =>
	element.type === "arrow" && !element.isDeleted;

// Make one per mounted editor, with the mutateElement of the module that editor runs.
// It runs on every onChange during a drag, so keep it well under a millisecond.
export function createFoldedRouteRelease(mutateElement: MutateElement) {
	const release = createRouteRelease();
	return (
		api: Pick<ExcalidrawImperativeAPI, "getSceneElementsIncludingDeleted" | "updateScene">,
		elements: readonly OrderedExcalidrawElement[],
		selectedElementIds?: Readonly<Record<string, true>>,
	): readonly OrderedExcalidrawElement[] => {
		const { elements: next, released } = release(elements, selectedElementIds);
		if (released.length === 0) return elements;
		api.updateScene({ elements: next });
		const live = new Map(
			api.getSceneElementsIncludingDeleted().map((element) => [element.id, element]),
		);
		for (const { id } of released) {
			const arrow = live.get(id);
			if (arrow && isArrow(arrow)) routeReleased(mutateElement, arrow, live);
		}
		return api.getSceneElementsIncludingDeleted();
	};
}
