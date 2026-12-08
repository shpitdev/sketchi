import {
	type WireframeComponent,
	type WireframeComponentType,
} from "../document/wireframe-schemas";
import { CARD_PAD, CARD_TITLE, type DeviceMetrics, MODAL_PAD, STACK_GAP } from "./device-metrics";
import { longestWord } from "./text-metrics";

export type TextAlign = "left" | "center";

export interface Context {
	readonly device: DeviceMetrics;
	readonly mobile: boolean;
	readonly inSidebar: boolean;
	/** The level an unleveled heading takes here. */
	readonly headingLevel: 1 | 2 | 3;
	readonly textAlign: TextAlign;
}

export function headingSize(component: WireframeComponent, context: Context): number {
	const level = (component.level ?? context.headingLevel) as 1 | 2 | 3;
	return context.device.headings[level - 1]!;
}

/** Headings and titles step down to these sizes before a word too long for them would overflow. */
export const HEADING_FLOOR = 16;

export const TITLE_FLOOR = 13;

/** The largest size from `size` down to `floor` at which every word of `text` fits `width`. */
export function fitSize(
	text: string | undefined,
	size: number,
	width: number,
	floor: number,
): number {
	let fit = size;
	while (fit > floor && longestWord(text, fit) > width) fit -= 1;
	return fit;
}

export function childContext(component: WireframeComponent, context: Context): Context {
	const type = component.type;
	const headingLevel =
		type === "header" || type === "footer" || type === "sidebar"
			? 3
			: type === "card" || type === "modal" || type === "section"
				? 2
				: context.headingLevel;
	const align = component.align ?? (type === "header" || type === "footer" ? "between" : "start");
	return {
		...context,
		inSidebar: context.inSidebar || type === "sidebar",
		headingLevel: Math.max(context.headingLevel, headingLevel) as 1 | 2 | 3,
		textAlign:
			type === "row" || type === "header" || type === "footer" || type === "grid"
				? "left"
				: align === "center"
					? "center"
					: "left",
	};
}

export const ROWS: ReadonlySet<string> = new Set(["row", "header", "footer"]);

export function containerTitleSize(type: WireframeComponentType, context: Context): number {
	if (type === "main") return context.device.headings[0];
	if (type === "section" || type === "modal" || type === "sidebar" || type === "header")
		return context.device.headings[2];
	return CARD_TITLE;
}

/** The padding inside a container, on each side. */
export function containerPad(
	type: WireframeComponentType,
	context: Context,
): { x: number; y: number } {
	if (type === "card") return { x: CARD_PAD, y: CARD_PAD };
	if (type === "modal") return { x: MODAL_PAD, y: MODAL_PAD };
	if (type === "sidebar") return { x: CARD_PAD, y: CARD_PAD };
	if (type === "header" || type === "footer") return { x: context.device.pad, y: 12 };
	return { x: 0, y: 0 };
}

export function containerGap(type: WireframeComponentType, context: Context): number {
	if (type === "header" || type === "footer") return context.device.barGap;
	if (type === "row") return context.device.rowGap;
	if (type === "grid") return context.device.gridGap;
	if (type === "main") return context.device.gap;
	return STACK_GAP;
}
