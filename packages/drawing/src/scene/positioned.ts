import { type CanvasElement } from "./schema";

/** A scene element placed by its own x and y; connectors and lines are placed by their points. */
export type PositionedCanvasElement = Extract<
	CanvasElement,
	{ readonly x: number; readonly y: number }
>;

export function isPositioned(element: CanvasElement): element is PositionedCanvasElement {
	return "x" in element && "y" in element;
}
