import {
	estimateTextWidth,
	SKETCHI_DIAGRAM_PALETTE,
	type CanvasLineElement as LineSceneElement,
	type CanvasShapeElement as NodeSceneElement,
	type CanvasPoint as ScenePoint,
	type CanvasTextElement as TextSceneElement,
} from "@sketchi/drawing";
import { LINE_HEIGHT } from "../layout/device-metrics";
import { type Box } from "../layout/laid-component";
import { type TextAlign } from "../layout/layout-context";
import { type Wrapped } from "../layout/text-metrics";

export const INK = SKETCHI_DIAGRAM_PALETTE.ink;

export const TEXT = "#495057";

export const MUTED = "#868e96";

export const STROKE = "#495057";

export const LINE = "#adb5bd";

export const PLACEHOLDER = "#ced4da";

export const FILL = "#f1f3f5";

export const FILL_DARK = "#e9ecef";

export const WHITE = "#ffffff";

/** The one accent: primary actions, links, and what is selected or on. */
export const WIREFRAME_ACCENT = "#1971c2";

export const ACCENT_TINT = "#e7f5ff";

export const SCRIM = "#343a40";

export const WIDGET = "wireframe-widget" as const;

export const REGION = "wireframe-region" as const;

/** Where each element of a component goes: its groups and its screen's frame. */
export interface Scope {
	readonly groupIds: string[];
	readonly frameId: string;
	readonly opacity?: number;
}

/**
 * Excalifont's painted advance, narrower than the layout estimate, which errs
 * wide: a link's underline stops where its glyphs do.
 */
export function paintedWidth(text: string, fontSize: number): number {
	let units = 0;
	for (const char of text)
		units += /\p{Lu}/u.test(char)
			? 0.66
			: /[\p{Ll}\p{N}]/u.test(char)
				? 0.54
				: char === " "
					? 0.3
					: 0.42;
	return Math.min(Math.ceil(estimateTextWidth(text, fontSize)), Math.ceil(units * fontSize));
}

/** Free text at the top left of `box`, or centered across it. */
export function freeText(
	id: string,
	wrapped: Wrapped,
	fontSize: number,
	box: { readonly x: number; readonly y: number; readonly width: number },
	align: TextAlign,
	color: string,
	scope: Scope,
): TextSceneElement {
	return {
		type: "text",
		id,
		x: align === "left" ? box.x + wrapped.width / 2 : box.x + box.width / 2,
		y: box.y + wrapped.height / 2,
		text: wrapped.text,
		fontSize,
		lineHeight: LINE_HEIGHT,
		maxWidth: wrapped.width,
		textAlign: align,
		textColor: color,
		...scope,
	};
}

export function shape(
	id: string,
	kind: string,
	box: Box,
	role: typeof WIDGET | typeof REGION,
	style: { fill: string; stroke: string; shape?: "rectangle" | "ellipse"; strokeWidth?: 1 | 2 | 4 },
	label: string,
	scope: Scope,
): NodeSceneElement {
	return {
		type: "node",
		id,
		nodeId: id,
		kind: `wireframe:${kind}`,
		shape: style.shape ?? "rectangle",
		rendererRole: role,
		x: box.x,
		y: box.y,
		width: box.width,
		height: box.height,
		label,
		fillColor: style.fill,
		fillStyle: "solid",
		strokeColor: style.stroke,
		strokeWidth: style.strokeWidth ?? 1,
		...scope,
	};
}

export function line(
	id: string,
	points: readonly ScenePoint[],
	color: string,
	strokeWidth: 1 | 2 | 4,
	scope: Scope,
): LineSceneElement {
	return {
		type: "line",
		id,
		points: points.map((point) => ({
			x: Math.round(point.x * 100) / 100,
			y: Math.round(point.y * 100) / 100,
		})) as [ScenePoint, ScenePoint, ...ScenePoint[]],
		strokeColor: color,
		strokeWidth,
		...scope,
	};
}

/** A button's or avatar's label, bound to it and centered as Excalidraw centers it. */
export function boundText(
	id: string,
	container: NodeSceneElement,
	text: string,
	fontSize: number,
	maxWidth: number,
	color: string,
	scope: Scope,
): TextSceneElement {
	return {
		type: "text",
		id,
		containerId: container.id,
		x: container.x + container.width / 2,
		y: container.y + container.height / 2,
		text,
		fontSize,
		lineHeight: LINE_HEIGHT,
		maxWidth: Math.max(1, Math.floor(maxWidth)),
		textColor: color,
		...scope,
	};
}

/** A stadium (a rectangle with round ends) as polygon points from its top left. */
export function stadium(
	width: number,
	height: number,
): [ScenePoint, ScenePoint, ScenePoint, ...ScenePoint[]] {
	const radius = height / 2;
	const points: ScenePoint[] = [];
	const arc = (cx: number, from: number) => {
		for (let step = 0; step <= 8; step += 1) {
			const angle = from + (Math.PI * step) / 8;
			points.push({
				x: Math.round((cx + radius * Math.cos(angle)) * 100) / 100,
				y: Math.round((radius + radius * Math.sin(angle)) * 100) / 100,
			});
		}
	};
	arc(width - radius, -Math.PI / 2);
	arc(radius, Math.PI / 2);
	return points as [ScenePoint, ScenePoint, ScenePoint, ...ScenePoint[]];
}

/** The parts of a segment outside a box: a diagonal broken where a label sits. */
export function splitAround(
	from: ScenePoint,
	to: ScenePoint,
	hole: { left: number; right: number; top: number; bottom: number },
): (readonly [ScenePoint, ScenePoint])[] {
	// Liang–Barsky: the stretch of the segment inside the hole.
	const dx = to.x - from.x;
	const dy = to.y - from.y;
	let enter = 0;
	let leave = 1;
	for (const [p, q] of [
		[-dx, from.x - hole.left],
		[dx, hole.right - from.x],
		[-dy, from.y - hole.top],
		[dy, hole.bottom - from.y],
	] as const) {
		if (p === 0) {
			if (q < 0) return [[from, to]];
			continue;
		}
		const t = q / p;
		if (p < 0) enter = Math.max(enter, t);
		else leave = Math.min(leave, t);
	}
	if (enter >= leave) return [[from, to]];
	const at = (t: number) => ({ x: from.x + dx * t, y: from.y + dy * t });
	return [
		...(enter > 0.02 ? [[from, at(enter)] as const] : []),
		...(leave < 0.98 ? [[at(leave), to] as const] : []),
	];
}
