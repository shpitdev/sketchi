import { type CanvasElement } from "./schema";

export type PositionedCanvasElement = Extract<
	CanvasElement,
	{ readonly x: number; readonly y: number }
>;

export function isPositioned(element: CanvasElement): element is PositionedCanvasElement {
	return "x" in element && "y" in element;
}
