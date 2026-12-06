import {
	type CanvasElementBounds,
	type CanvasFrameElement,
	type CanvasNodeIcon,
	type CanvasShapeElement,
} from "../scene/schema";
import { estimateTextWidth } from "./text-metrics";

/**
 * Excalidraw paints a frame's name 3 px above its top-left corner in 14 px
 * Helvetica, 17.5 px tall, and cuts it to the frame's width; offline exports
 * paint it in Excalifont. The name box below pads that with a clearance.
 */
export const CANVAS_FRAME_NAME = Object.freeze({
	clearance: 4,
	fontSize: 14,
	height: 21,
});

/**
 * A group's logo, as tall as its name's line: a zone's sits this gap before
 * its label, and a frame's this far inside its top-left corner, within the
 * padding that keeps members and their routes off the frame's sides.
 */
export const CANVAS_GROUP_ICON = Object.freeze({ gap: 6, inset: 10, size: 18 });

/**
 * A zone's header strip across its top, which holds its label this far in from
 * the zone's left side, after its logo when it has one.
 */
export const CANVAS_ZONE_HEADER = Object.freeze({ height: 36, labelInset: 12 });

/** How far a group's logo pushes its name along: the logo and its gap. */
export function canvasGroupIconRun(icon: CanvasNodeIcon | undefined): number {
	return icon ? icon.size + CANVAS_GROUP_ICON.gap : 0;
}

/**
 * Absolute box of a group's logo. A zone draws it at the start of its header,
 * its label after it. A frame draws it inside its top-left corner, under its
 * name, so the logo is one of the frame's children and moves with it; outside
 * the frame, Excalidraw would clip it.
 */
export function canvasGroupIconBox(
	element:
		| Pick<CanvasFrameElement, "icon" | "type" | "x" | "y">
		| Pick<CanvasShapeElement, "icon" | "type" | "x" | "y">,
): CanvasElementBounds | undefined {
	const { icon } = element;
	if (!icon) return undefined;
	return element.type === "frame"
		? {
				x: element.x + CANVAS_GROUP_ICON.inset,
				y: element.y + CANVAS_GROUP_ICON.inset,
				width: icon.size,
				height: icon.size,
			}
		: {
				x: element.x + CANVAS_ZONE_HEADER.labelInset,
				y: element.y + (CANVAS_ZONE_HEADER.height - icon.size) / 2,
				width: icon.size,
				height: icon.size,
			};
}

/** Glyphs wider than an em in Helvetica (W, M, @, %) and in Excalifont (%). */
const WIDEST_NAME_GLYPHS = /[@%MW]/u;
/** Capitals, digits, m, w and wide symbols: up to 0.86 em in either face. */
const WIDE_NAME_GLYPHS = /[A-Z0-9mw#$&_~]/u;
const nameGlyphs = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * Width a frame's name can paint in Helvetica or Excalifont, glyph by glyph,
 * never less than it does: wide capitals and symbols take a full em, other
 * capitals, digits and wide letters 0.86 em, and the remaining ASCII the
 * shared 0.62 em. Other scripts keep the shared estimate, at least 0.86 em.
 */
export function canvasFrameNameWidth(name: string): number {
	const { fontSize } = CANVAS_FRAME_NAME;
	let width = 0;
	for (const { segment } of nameGlyphs.segment(name)) {
		width += WIDEST_NAME_GLYPHS.test(segment)
			? 1.02 * fontSize
			: WIDE_NAME_GLYPHS.test(segment)
				? 0.86 * fontSize
				: /^[\x20-\x7e]$/u.test(segment)
					? estimateTextWidth(segment, fontSize)
					: Math.max(0.86 * fontSize, estimateTextWidth(segment, fontSize));
	}
	return Math.ceil(width);
}

/** A route closer than this to a frame's outline, and running along it, reads as part of it. */
export const GROUP_OUTLINE_CLEARANCE = 8;

interface Box {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

/** Where a frame's name is painted, padded by its clearance. */
export function canvasFrameNameBox(frame: Box & { readonly name?: string | undefined }): Box {
	const { clearance, height } = CANVAS_FRAME_NAME;
	const width = canvasFrameNameWidth(frame.name ?? "Frame");
	return {
		x: frame.x - clearance,
		y: frame.y - height - clearance,
		width: width + 2 * clearance,
		height: height + clearance - 1,
	};
}
