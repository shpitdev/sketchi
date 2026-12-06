import { type ExcalidrawElement } from "./scene";
import { type BindableShape } from "./excalidraw-binding";

// Reading an exported element's fields, shared by conversion and scene validation.

export const SHAPE_TYPES = new Set(["rectangle", "ellipse", "diamond"]);
export const TEXT_HORIZONTAL_PADDING = 24;
export const TEXT_VERTICAL_PADDING = 18;

export type BindingKey = "startBinding" | "endBinding";

export interface ElementBounds {
	height: number;
	width: number;
	x: number;
	y: number;
}

export function numericValue(value: unknown): number | null {
	return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function finitePointTuple(value: unknown): [number, number] | null {
	if (!Array.isArray(value) || value.length < 2) {
		return null;
	}

	const x = numericValue(value[0]);
	const y = numericValue(value[1]);

	return x === null || y === null ? null : [x, y];
}

export function elementBounds(element: ExcalidrawElement): ElementBounds | null {
	const x = numericValue(element.x);
	const y = numericValue(element.y);
	const width = numericValue(element.width);
	const height = numericValue(element.height);

	return x === null || y === null || width === null || height === null
		? null
		: { x, y, width, height };
}

/** An exported shape as the binding geometry reads it; null without a box. */
export function bindableShape(element: ExcalidrawElement | undefined): BindableShape | undefined {
	const bounds = element ? elementBounds(element) : null;
	if (!element || !bounds) return undefined;
	const roundness = element.roundness;
	return {
		...bounds,
		type: element.type,
		angle: numericValue(element.angle) ?? 0,
		roundness:
			roundness !== null &&
			typeof roundness === "object" &&
			typeof (roundness as { type?: unknown }).type === "number"
				? (roundness as { type: number; value?: number })
				: null,
	};
}

export type RoutePoint = { x: number; y: number };
