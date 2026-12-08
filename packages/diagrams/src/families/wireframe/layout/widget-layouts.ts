import {
	WIREFRAME_DEFAULT_TABLE_ROWS,
	WIREFRAME_DEFAULT_TEXT_LINES,
	type WireframeComponent,
} from "../document/wireframe-schemas";
import { wrapTextToWidth } from "@sketchi/drawing";
import {
	AVATAR,
	BADGE_HEIGHT,
	BODY,
	BOX,
	BULLET,
	FIELD_PAD,
	ICON,
	LABEL,
	LABEL_GAP,
	MEASURE,
	PLACEHOLDER_PITCH,
	SMALL,
	TAB_PAD,
	TRACK_HEIGHT,
	TRACK_WIDTH,
	WIREFRAME_DEVICE_METRICS,
} from "./device-metrics";
import { type Laid, leaf, type PlacedItem } from "./laid-component";
import { type Context, fitSize, HEADING_FLOOR, headingSize } from "./layout-context";
import { breadcrumbText, tableHeaders, waterFill } from "./measure";
import { lineWidth, longestWord, wrap, type Wrapped } from "./text-metrics";

export function layoutHeading(
	component: WireframeComponent,
	context: Context,
	width: number,
	path: string,
): Laid {
	const size = fitSize(component.text, headingSize(component, context), width, HEADING_FLOOR);
	const text = wrap(component.text ?? "", width, size);
	return leaf(component, path, width, text.height, {
		kind: "heading",
		text,
		size,
		align: context.textAlign,
	});
}

export function layoutText(
	component: WireframeComponent,
	context: Context,
	width: number,
	path: string,
): Laid {
	if (component.text) {
		const text = wrap(component.text, Math.min(width, MEASURE), BODY);
		return leaf(component, path, width, text.height, {
			kind: "text",
			text,
			align: context.textAlign,
		});
	}
	const lines = component.lines ?? WIREFRAME_DEFAULT_TEXT_LINES;
	return leaf(component, path, width, lines * PLACEHOLDER_PITCH, {
		kind: "text-lines",
		lines,
		align: context.textAlign,
	});
}

export function layoutLink(
	component: WireframeComponent,
	context: Context,
	width: number,
	path: string,
): Laid {
	const touch = context.device.touch;
	const text = wrap(component.text ?? "", width, BODY);
	const height = Math.max(text.height + 3, context.mobile ? touch : 0);
	return leaf(
		component,
		path,
		Math.min(width, Math.max(text.width, context.mobile ? touch : 0)),
		height,
		{ kind: "link", text, align: context.textAlign },
	);
}

export function layoutBadge(component: WireframeComponent, width: number, path: string): Laid {
	const text = wrap(component.text ?? "", width - 16, SMALL);
	const height = Math.max(BADGE_HEIGHT, text.height + 8);
	return leaf(component, path, Math.min(width, text.width + 16), height, { kind: "badge", text });
}

export function layoutButton(
	component: WireframeComponent,
	context: Context,
	width: number,
	path: string,
): Laid {
	const own = Math.min(width, Math.max(80, lineWidth(component.text, BODY) + 32));
	const text = wrapTextToWidth(component.text ?? "", own - 32, BODY);
	const lines = text.split("\n").length;
	const height = Math.max(context.device.control, Math.ceil(lines * BODY * 1.35) + 18);
	return leaf(component, path, own, height, { kind: "button", text });
}

export function layoutChoice(
	component: WireframeComponent,
	context: Context,
	width: number,
	path: string,
): Laid {
	const text = wrap(component.label ?? "", width - BOX - 8, BODY);
	const height = Math.max(BOX, text.height, context.device.touch);
	return leaf(component, path, Math.min(width, BOX + 8 + text.width), height, {
		kind: "choice",
		text,
	});
}

export function layoutToggle(
	component: WireframeComponent,
	context: Context,
	width: number,
	path: string,
): Laid {
	const text = wrap(component.label ?? "", width - 16 - TRACK_WIDTH, BODY);
	const height = Math.max(TRACK_HEIGHT, text.height, context.device.touch);
	return leaf(component, path, width, height, { kind: "toggle", text });
}

export function layoutBreadcrumbs(
	component: WireframeComponent,
	width: number,
	path: string,
): Laid {
	const text = wrap(breadcrumbText(component), width, LABEL);
	return leaf(component, path, Math.min(width, text.width), text.height, {
		kind: "breadcrumbs",
		text,
	});
}

export function layoutAvatar(component: WireframeComponent, context: Context, path: string): Laid {
	const size = context.mobile ? Math.max(AVATAR, context.device.touch) : AVATAR;
	return leaf(component, path, size, size, { kind: "avatar", size });
}

export function layoutIcon(
	component: WireframeComponent,
	context: Context,
	width: number,
	path: string,
): Laid {
	const hit = context.mobile ? context.device.touch : ICON;
	const text = component.label ? wrap(component.label, width - hit - 8, BODY) : undefined;
	const height = Math.max(hit, text?.height ?? 0);
	return leaf(component, path, Math.min(width, hit + (text ? 8 + text.width : 0)), height, {
		kind: "icon",
		hit,
		text,
	});
}

export function layoutList(component: WireframeComponent, width: number, path: string): Laid {
	const texts = (component.items ?? []).map((item) => wrap(item, width - BULLET - 12, BODY));
	const height =
		texts.reduce((sum, text) => sum + text.height, 0) + 8 * Math.max(0, texts.length - 1);
	return leaf(component, path, width, height, { kind: "list", texts });
}

export function layoutField(
	component: WireframeComponent,
	context: Context,
	width: number,
	path: string,
): Laid {
	const { device } = context;
	const type = component.type;
	const label = component.label ? wrap(component.label, width, LABEL) : undefined;
	const inside =
		component.value ?? component.placeholder ?? (type === "search" ? "Search" : undefined);
	const trailing = type === "select" || type === "search" ? 36 : 0;
	const text = inside ? wrap(inside, width - 2 * FIELD_PAD - trailing, BODY) : undefined;
	const rows = type === "textarea" ? (component.rows ?? 3) : 1;
	const boxHeight =
		type === "textarea"
			? Math.max(device.control, rows * PLACEHOLDER_PITCH + 16, (text?.height ?? 0) + 20)
			: Math.max(device.control, (text?.height ?? 0) + 16);
	const top = label ? label.height + LABEL_GAP : 0;
	return leaf(component, path, width, top + boxHeight, {
		kind: "field",
		label,
		text,
		inside,
		top,
		boxHeight,
	});
}

/** Tabs and horizontal nav items run in lines that wrap; a sidebar's nav stacks. */
export function layoutItems(
	component: WireframeComponent,
	context: Context,
	width: number,
	path: string,
	kind: "tabs" | "nav",
): Laid {
	const items = component.items ?? [];
	const vertical = kind === "nav" && context.inSidebar;
	const height = Math.max(kind === "tabs" ? 38 : 36, context.device.touch);
	const gap = 4;
	const placed: PlacedItem[] = [];
	/** The bottom of each line of items; tabs draw a rule along each. */
	const bottoms: number[] = [];
	if (vertical) {
		for (const item of items) {
			const text = wrap(item, width - 2 * TAB_PAD, BODY);
			const top = placed.length ? placed.at(-1)!.box.y + placed.at(-1)!.box.height + gap : 0;
			placed.push({
				item,
				text,
				box: { x: 0, y: top, width, height: Math.max(height, text.height + 16) },
			});
		}
	} else {
		let x = 0;
		let y = 0;
		let row: { item: string; text: Wrapped; x: number; width: number }[] = [];
		const close = () => {
			const lineHeight = Math.max(height, ...row.map(({ text }) => text.height + 16));
			for (const entry of row)
				placed.push({
					item: entry.item,
					text: entry.text,
					box: { x: entry.x, y, width: entry.width, height: lineHeight },
				});
			bottoms.push(y + lineHeight);
			y += lineHeight + gap;
			row = [];
			x = 0;
		};
		for (const item of items) {
			const text = wrap(item, width - 2 * TAB_PAD, BODY);
			const itemWidth = Math.min(width, text.width + 2 * TAB_PAD);
			if (x > 0 && x + itemWidth > width) close();
			row.push({ item, text, x, width: itemWidth });
			x += itemWidth + gap;
		}
		if (row.length) close();
	}
	const total = Math.max(0, ...placed.map(({ box }) => box.y + box.height));
	const used = vertical ? width : Math.max(0, ...placed.map(({ box }) => box.x + box.width));
	const ownWidth = kind === "tabs" || vertical ? width : Math.min(width, used);
	const centered = !vertical && context.textAlign === "center";
	return leaf(component, path, ownWidth, total + (kind === "tabs" ? 1 : 0), {
		kind,
		placed,
		bottoms,
		used,
		centered,
	});
}

export function layoutImage(
	component: WireframeComponent,
	context: Context,
	width: number,
	path: string,
): Laid {
	const ratio = component.aspect === "square" ? 1 : component.aspect === "tall" ? 4 / 3 : 9 / 16;
	const cap = context.mobile ? 280 : context.device === WIREFRAME_DEVICE_METRICS.tablet ? 360 : 480;
	// A capped height narrows the box, so a square stays square.
	const own = Math.max(
		Math.min(width, longestWord(component.label, LABEL) + 24),
		Math.min(width, Math.round(cap / ratio)),
	);
	const height = Math.max(48, Math.min(cap, Math.round(own * ratio)));
	const label = component.label ? wrap(component.label, own - 24, LABEL) : undefined;
	return leaf(component, path, own, Math.max(height, (label?.height ?? 0) + 24), {
		kind: "image",
		label,
	});
}

export function layoutChart(component: WireframeComponent, width: number, path: string): Laid {
	const label = component.label ? wrap(component.label, width - 24, LABEL) : undefined;
	const plotHeight = Math.max(120, Math.min(280, Math.round(width * 0.4)));
	const head = label ? label.height + 12 : 0;
	const height = 16 + head + plotHeight + 16;
	return leaf(component, path, width, height, { kind: "chart", label, head, plotHeight });
}

/** Columns share a table's width, each at least its header's longest word. */
function tableColumns(headers: readonly string[], width: number): number[] | undefined {
	const mins = headers.map((header) => longestWord(header, LABEL) + 2 * FIELD_PAD);
	const total = mins.reduce((sum, min) => sum + min, 0);
	if (total > width) return undefined;
	return waterFill(mins, width);
}

export function layoutTable(
	component: WireframeComponent,
	context: Context,
	width: number,
	path: string,
): Laid {
	const headers = tableHeaders(component);
	const rows = component.rows ?? WIREFRAME_DEFAULT_TABLE_ROWS;
	const columns = tableColumns(headers, width);
	const rowHeight = context.mobile ? 44 : 40;
	if (columns) {
		const texts = headers.map((header, index) =>
			wrap(header, columns[index]! - 2 * FIELD_PAD, LABEL),
		);
		const headHeight = Math.max(rowHeight, Math.max(...texts.map((text) => text.height)) + 16);
		const height = headHeight + rows * rowHeight;
		return leaf(component, path, width, height, {
			kind: "column-table",
			headers,
			columns,
			texts,
			headHeight,
			rows,
			rowHeight,
		});
	}
	// Too narrow for side-by-side columns: each row stacks its fields, header beside a value line.
	const headerWidth = Math.min(
		Math.floor(width / 2),
		Math.max(...headers.map((header) => lineWidth(header, LABEL))),
	);
	const texts = headers.map((header) =>
		wrap(header, Math.max(headerWidth, longestWord(header, LABEL)), LABEL),
	);
	const fieldHeights = texts.map((text) => Math.max(24, text.height + 6));
	const recordHeight = fieldHeights.reduce((sum, value) => sum + value, 0) + 16;
	const height = rows * recordHeight;
	return leaf(component, path, width, height, {
		kind: "record-table",
		headers,
		texts,
		headerWidth,
		fieldHeights,
		recordHeight,
		rows,
	});
}
