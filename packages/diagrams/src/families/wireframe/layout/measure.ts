import { type WireframeAlignment, type WireframeComponent } from "../document/wireframe-schemas";
import {
	AVATAR,
	BODY,
	BOX,
	BULLET,
	FIELD_PAD,
	ICON,
	LABEL,
	MEASURE,
	SMALL,
	TAB_PAD,
	TRACK_WIDTH,
} from "./device-metrics";
import {
	childContext,
	containerGap,
	containerPad,
	containerTitleSize,
	type Context,
	HEADING_FLOOR,
	headingSize,
	ROWS,
	TITLE_FLOOR,
} from "./layout-context";
import { lineWidth, longestWord } from "./text-metrics";

interface Measure {
	/** The narrowest width at which nothing overflows. */
	readonly min: number;
	/** The width it takes when it hugs its content. */
	readonly pref: number;
	/** Whether it fills the width a column or row leaves it. */
	readonly grow: boolean;
	/** The widest it stretches down a column; a settings row stays readable. */
	readonly max?: number;
}

/** The width a column gives a child: fields fill it unless the column centers or ends them. */
export function columnWidth(size: Measure, width: number, align: WireframeAlignment): number {
	const fills = (align === "start" || align === "between") && size.grow;
	return Math.max(
		size.min,
		fills ? Math.min(width, size.max ?? width) : Math.min(width, size.pref),
	);
}

export function measure(component: WireframeComponent, context: Context): Measure {
	switch (component.type) {
		case "heading":
		case "text":
		case "link":
		case "badge":
		case "button":
		case "breadcrumbs":
			return measureWords(component, context);
		case "input":
		case "textarea":
		case "select":
		case "search":
			return measureField(component);
		case "checkbox":
		case "radio":
		case "toggle":
		case "tabs":
		case "nav":
		case "avatar":
		case "icon":
			return measureControl(component, context);
		case "image":
		case "chart":
		case "table":
		case "list":
		case "divider":
			return measureBlock(component);
		default:
			return measureContainer(component, context);
	}
}

function measureWords(component: WireframeComponent, context: Context): Measure {
	switch (component.type) {
		case "heading": {
			const size = headingSize(component, context);
			return {
				min: longestWord(component.text, Math.min(size, HEADING_FLOOR)),
				pref: lineWidth(component.text, size),
				grow: true,
			};
		}
		case "text":
			return component.text
				? {
						min: longestWord(component.text, BODY),
						pref: Math.min(MEASURE, lineWidth(component.text, BODY)),
						grow: true,
					}
				: { min: 80, pref: 320, grow: true };
		case "link":
			return {
				min: longestWord(component.text, BODY),
				pref: lineWidth(component.text, BODY),
				grow: false,
			};
		case "badge":
			return {
				min: longestWord(component.text, SMALL) + 16,
				pref: lineWidth(component.text, SMALL) + 16,
				grow: false,
			};
		case "button":
			return {
				min: Math.max(48, longestWord(component.text, BODY) + 32),
				pref: Math.max(80, lineWidth(component.text, BODY) + 32),
				grow: false,
			};
		default: {
			const text = breadcrumbText(component);
			return { min: longestWord(text, LABEL), pref: lineWidth(text, LABEL), grow: false };
		}
	}
}

function measureField(component: WireframeComponent): Measure {
	const inner =
		component.value ?? component.placeholder ?? (component.type === "search" ? "Search" : "");
	const trailing = component.type === "select" || component.type === "search" ? 36 : 0;
	const min = Math.max(
		component.type === "search" ? 140 : 120,
		longestWord(component.label, LABEL),
		longestWord(inner, BODY) + 2 * FIELD_PAD + trailing,
	);
	const pref = Math.max(
		min,
		component.type === "search" ? 280 : 320,
		Math.min(480, lineWidth(inner, BODY) + 2 * FIELD_PAD + trailing),
	);
	return { min, pref, grow: true };
}

function measureControl(component: WireframeComponent, context: Context): Measure {
	const touch = context.device.touch;
	switch (component.type) {
		case "checkbox":
		case "radio":
			return {
				min: BOX + 8 + longestWord(component.label, BODY),
				pref: BOX + 8 + lineWidth(component.label, BODY),
				grow: false,
			};
		case "toggle":
			return {
				min: longestWord(component.label, BODY) + 16 + TRACK_WIDTH,
				pref: lineWidth(component.label, BODY) + 16 + TRACK_WIDTH,
				grow: true,
				max: MEASURE,
			};
		case "tabs": {
			// An item wraps at whole words, so its longest word is all it needs.
			const items = component.items ?? [];
			const widths = items.map((item) => lineWidth(item, BODY) + 2 * TAB_PAD);
			return {
				min: Math.max(0, ...items.map((item) => longestWord(item, BODY) + 2 * TAB_PAD)),
				pref: widths.reduce((sum, width) => sum + width, 0) + 4 * Math.max(0, widths.length - 1),
				grow: true,
			};
		}
		case "nav": {
			const items = component.items ?? [];
			const widths = items.map((item) => lineWidth(item, BODY) + 2 * TAB_PAD);
			const min = Math.max(0, ...items.map((item) => longestWord(item, BODY) + 2 * TAB_PAD));
			return context.inSidebar
				? { min, pref: Math.max(0, ...widths), grow: true }
				: {
						min,
						pref:
							widths.reduce((sum, width) => sum + width, 0) + 4 * Math.max(0, widths.length - 1),
						grow: false,
					};
		}
		case "avatar": {
			const size = context.mobile ? Math.max(AVATAR, touch) : AVATAR;
			return { min: size, pref: size, grow: false };
		}
		default: {
			const glyph = Math.max(ICON, context.mobile ? touch : ICON);
			return {
				min: glyph + (component.label ? 8 + longestWord(component.label, BODY) : 0),
				pref: glyph + (component.label ? 8 + lineWidth(component.label, BODY) : 0),
				grow: false,
			};
		}
	}
}

function measureBlock(component: WireframeComponent): Measure {
	switch (component.type) {
		case "image":
			return { min: Math.max(48, longestWord(component.label, LABEL) + 24), pref: 320, grow: true };
		case "chart":
			return {
				min: Math.max(160, longestWord(component.label, LABEL) + 24),
				pref: 360,
				grow: true,
			};
		case "table": {
			const headers = tableHeaders(component);
			const stacked =
				Math.max(...headers.map((header) => longestWord(header, LABEL))) + 3 * FIELD_PAD + 48;
			const pref = headers.reduce(
				(sum, header) => sum + lineWidth(header, LABEL) + 2 * FIELD_PAD + 32,
				0,
			);
			return { min: stacked, pref: Math.max(stacked, pref), grow: true };
		}
		case "list": {
			const items = component.items ?? [];
			return {
				min: BULLET + 12 + Math.max(0, ...items.map((item) => longestWord(item, BODY))),
				pref: BULLET + 12 + Math.max(0, ...items.map((item) => lineWidth(item, BODY))),
				grow: true,
			};
		}
		default:
			return { min: 1, pref: 1, grow: true };
	}
}

function measureContainer(component: WireframeComponent, context: Context): Measure {
	const type = component.type;
	const inner = childContext(component, context);
	const pad = containerPad(type, context);
	const gap = containerGap(type, context);
	const children = (component.children ?? []).map((child) => measure(child, inner));
	const titleSize = containerTitleSize(type, context);
	const title = component.title;
	const titleMin =
		longestWord(title, Math.min(titleSize, TITLE_FLOOR)) + (type === "modal" ? 32 : 0);
	const titlePref = lineWidth(title, titleSize);
	const widestMin = Math.max(0, titleMin, ...children.map((child) => child.min));
	if (type === "sidebar" && !context.mobile) {
		const width = Math.max(context.device.sidebar, widestMin + 2 * pad.x);
		return { min: width, pref: width, grow: false };
	}
	if (type === "modal") {
		// A dialog keeps its device's width where it has room; nested in a narrow column it narrows.
		const min = widestMin + 2 * pad.x;
		return {
			min,
			pref: Math.max(
				min,
				Math.min(context.device.modal, context.device.width - 2 * context.device.pad),
			),
			grow: false,
		};
	}
	if (ROWS.has(type)) {
		// A row wraps, so its narrowest is its widest child. Its title leads it as the heading it draws.
		const items = [
			...(title ? [measure({ type: "heading", text: title }, inner)] : []),
			...children,
		];
		return {
			min: Math.max(0, ...items.map((child) => child.min)) + 2 * pad.x,
			pref:
				items.reduce((sum, child) => sum + child.pref, 0) +
				gap * Math.max(0, items.length - 1) +
				2 * pad.x,
			grow: true,
		};
	}
	if (type === "grid") {
		const columns = Math.max(
			1,
			Math.min(typeof component.columns === "number" ? component.columns : 1, children.length || 1),
		);
		const widestPref = Math.max(0, ...children.map((child) => child.pref));
		return {
			min: widestMin,
			pref: Math.max(titlePref, columns * widestPref + gap * (columns - 1)),
			grow: true,
		};
	}
	return {
		min: widestMin + 2 * pad.x,
		pref: Math.max(titlePref, ...children.map((child) => child.pref)) + 2 * pad.x,
		grow: true,
	};
}

export function breadcrumbText(component: WireframeComponent): string {
	return (component.items ?? []).join("  ›  ");
}

export function tableHeaders(component: WireframeComponent): readonly string[] {
	return Array.isArray(component.columns) ? component.columns : [];
}

/**
 * Widths at least `mins` that sum to `total`, as even as the mins allow:
 * the widest keep their min and the rest share what is left.
 */
export function waterFill(mins: readonly number[], total: number): number[] {
	const result = Array.from({ length: mins.length }, () => 0);
	const order = mins.map((min, index) => ({ min, index })).toSorted((a, b) => b.min - a.min);
	let remaining = total;
	let count = mins.length;
	const free: number[] = [];
	for (const { min, index } of order) {
		if (free.length === 0 && min > remaining / count) {
			result[index] = min;
			remaining -= min;
			count -= 1;
		} else free.push(index);
	}
	free.sort((a, b) => a - b);
	const share = free.length ? Math.floor(remaining / free.length) : 0;
	let extra = remaining - share * free.length;
	for (const index of free) {
		result[index] = share + (extra > 0 ? 1 : 0);
		if (extra > 0) extra -= 1;
	}
	return result;
}
