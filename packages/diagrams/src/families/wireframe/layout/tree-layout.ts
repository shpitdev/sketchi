import { type WireframeAlignment, type WireframeComponent } from "../document/wireframe-schemas";
import { STACK_GAP } from "./device-metrics";
import { type Laid, leaf, type WireframeFlow } from "./laid-component";
import {
	childContext,
	containerGap,
	containerPad,
	containerTitleSize,
	type Context,
	fitSize,
	ROWS,
	TITLE_FLOOR,
} from "./layout-context";
import { columnWidth, measure, waterFill } from "./measure";
import { wrap, type Wrapped } from "./text-metrics";
import {
	layoutAvatar,
	layoutBadge,
	layoutBreadcrumbs,
	layoutButton,
	layoutChart,
	layoutChoice,
	layoutField,
	layoutHeading,
	layoutIcon,
	layoutImage,
	layoutItems,
	layoutLink,
	layoutList,
	layoutTable,
	layoutText,
	layoutToggle,
} from "./widget-layouts";

/** Lay a component out at `width`, which is never below its min. */
export function layoutComponent(
	component: WireframeComponent,
	context: Context,
	width: number,
	path: string,
	titleHeight?: number,
): Laid {
	switch (component.type) {
		case "heading":
			return layoutHeading(component, context, width, path);
		case "text":
			return layoutText(component, context, width, path);
		case "link":
			return layoutLink(component, context, width, path);
		case "badge":
			return layoutBadge(component, width, path);
		case "button":
			return layoutButton(component, context, width, path);
		case "input":
		case "textarea":
		case "select":
		case "search":
			return layoutField(component, context, width, path);
		case "checkbox":
		case "radio":
			return layoutChoice(component, context, width, path);
		case "toggle":
			return layoutToggle(component, context, width, path);
		case "tabs":
		case "nav":
			return layoutItems(component, context, width, path, component.type);
		case "breadcrumbs":
			return layoutBreadcrumbs(component, width, path);
		case "avatar":
			return layoutAvatar(component, context, path);
		case "icon":
			return layoutIcon(component, context, width, path);
		case "image":
			return layoutImage(component, context, width, path);
		case "chart":
			return layoutChart(component, width, path);
		case "table":
			return layoutTable(component, context, width, path);
		case "list":
			return layoutList(component, width, path);
		case "divider":
			return leaf(component, path, width, 1, { kind: "divider" });
		default:
			return layoutContainer(component, context, width, path, titleHeight);
	}
}

/** Children down a column at `width`: fields stretch unless the column centers or ends them. */
function stackColumn(
	children: readonly WireframeComponent[],
	context: Context,
	width: number,
	gap: number,
	align: WireframeAlignment,
	paths: readonly string[],
): { laid: Laid[]; height: number } {
	let y = 0;
	const laid = children.map((child, index) => {
		const own = columnWidth(measure(child, context), width, align);
		const placed = layoutComponent(child, context, own, paths[index]!);
		placed.x =
			align === "center"
				? Math.floor((width - placed.width) / 2)
				: align === "end"
					? width - placed.width
					: 0;
		placed.y = y;
		y += placed.height + gap;
		return placed;
	});
	return { laid, height: Math.max(0, y - gap) };
}

/** Children across a row at `width`, wrapping onto new lines rather than overflowing. */
function arrangeRow(
	children: readonly WireframeComponent[],
	context: Context,
	width: number,
	gap: number,
	align: WireframeAlignment,
	paths: readonly string[],
): { laid: Laid[]; height: number; spread: boolean } {
	const sizes = children.map((child) => measure(child, context));
	const hugging = align === "center" || align === "end";
	const lines: number[][] = [];
	let current: number[] = [];
	let used = 0;
	sizes.forEach((size, index) => {
		const need = size.min;
		if (current.length > 0 && used + gap + need > width) {
			lines.push(current);
			current = [];
			used = 0;
		}
		used += (current.length > 0 ? gap : 0) + need;
		current.push(index);
	});
	if (current.length) lines.push(current);
	const laid: Laid[] = [];
	let y = 0;
	let spread = false;
	for (const members of lines) {
		const available = width - gap * (members.length - 1);
		const mins = members.map((index) => sizes[index]!.min);
		const minTotal = mins.reduce((sum, min) => sum + min, 0);
		const growing = members.filter((index) => !hugging && sizes[index]!.grow);
		const hugs = members.filter((index) => hugging || !sizes[index]!.grow);
		const widths = new Map(members.map((index) => [index, sizes[index]!.min]));
		let free = available - minTotal;
		const hugNeed = hugs.reduce(
			(sum, index) => sum + Math.max(0, sizes[index]!.pref - sizes[index]!.min),
			0,
		);
		for (const index of hugs) {
			const room = Math.max(0, sizes[index]!.pref - sizes[index]!.min);
			const share = hugNeed <= free ? room : Math.floor((room * free) / Math.max(1, hugNeed));
			widths.set(index, sizes[index]!.min + share);
		}
		free = available - [...widths.values()].reduce((sum, value) => sum + value, 0);
		if (growing.length > 0 && free > 0) {
			const filled = waterFill(
				growing.map((index) => widths.get(index)!),
				growing.reduce((sum, index) => sum + widths.get(index)!, 0) + free,
			);
			growing.forEach((index, at) => widths.set(index, filled[at]!));
		}
		const placed = layoutLine((titleHeight) =>
			members.map((index) =>
				layoutComponent(children[index]!, context, widths.get(index)!, paths[index]!, titleHeight),
			),
		);
		const lineHeight = Math.max(0, ...placed.map((item) => item.height));
		const taken = placed.reduce((sum, item) => sum + item.width, 0) + gap * (placed.length - 1);
		const leftover = Math.max(0, width - taken);
		let x = align === "center" ? Math.floor(leftover / 2) : align === "end" ? leftover : 0;
		const between = align === "between" && placed.length > 1 && leftover > 0;
		spread ||= between;
		const step = between ? leftover / (placed.length - 1) : 0;
		placed.forEach((item, at) => {
			item.x = Math.round(x + (between ? step * at : 0));
			if (item.stretch) item.height = lineHeight;
			item.y = y + Math.round((lineHeight - item.height) / 2);
			x += item.width + gap;
			laid.push(item);
		});
		y += lineHeight + gap;
	}
	return { laid, height: Math.max(0, y - gap), spread };
}

function arrangeGrid(
	component: WireframeComponent,
	children: readonly WireframeComponent[],
	context: Context,
	width: number,
	gap: number,
	paths: readonly string[],
): { laid: Laid[]; height: number } {
	const sizes = children.map((child) => measure(child, context));
	const widest = Math.max(0, ...sizes.map((size) => size.min));
	let columns = Math.max(
		1,
		Math.min(typeof component.columns === "number" ? component.columns : 1, children.length),
	);
	const cell = (count: number) => Math.floor((width - gap * (count - 1)) / count);
	while (columns > 1 && cell(columns) < widest) columns -= 1;
	const cellWidth = cell(columns);
	const laid: Laid[] = [];
	let y = 0;
	for (let start = 0; start < children.length; start += columns) {
		const row = layoutLine((titleHeight) =>
			children
				.slice(start, start + columns)
				.map((child, at) =>
					layoutComponent(
						child,
						context,
						Math.max(cellWidth, sizes[start + at]!.min),
						paths[start + at]!,
						titleHeight,
					),
				),
		);
		const rowHeight = Math.max(...row.map((item) => item.height));
		row.forEach((item, at) => {
			item.x = at * (cellWidth + gap);
			item.y = y;
			if (item.stretch) item.height = rowHeight;
			laid.push(item);
		});
		y += rowHeight + gap;
	}
	return { laid, height: Math.max(0, y - gap) };
}

/** A container's title, drawn as a heading-sized line at its top. */
function containerTitle(
	component: WireframeComponent,
	context: Context,
	width: number,
): { readonly text: Wrapped; readonly size: number } | undefined {
	if (!component.title || ROWS.has(component.type)) return undefined;
	const room = component.type === "modal" ? width - 32 : width;
	const size = fitSize(
		component.title,
		containerTitleSize(component.type, context),
		room,
		TITLE_FLOOR,
	);
	return { text: wrap(component.title, room, size), size };
}

function layoutContainer(
	component: WireframeComponent,
	context: Context,
	width: number,
	path: string,
	titleHeight?: number,
): Laid {
	const type = component.type;
	const inner = childContext(component, context);
	const pad = containerPad(type, context);
	const gap = containerGap(type, context);
	const align = component.align ?? (type === "header" || type === "footer" ? "between" : "start");
	const contentWidth = width - 2 * pad.x;
	const children = component.children ?? [];
	const fitted = containerTitle(component, context, contentWidth);
	const title = fitted?.text;
	const titleSize = fitted?.size ?? containerTitleSize(type, context);
	const close = type === "modal" ? wrap("×", 24, 20) : undefined;
	// A modal's close mark keeps a row of its own above the content, title or none.
	// A title shares the height of the tallest beside it, so what follows each lines up.
	const headHeight = Math.max(
		title ? Math.max(title.height, titleHeight ?? 0) : 0,
		close?.height ?? 0,
	);
	const titleGap = headHeight && children.length ? (type === "modal" ? 16 : STACK_GAP) : 0;
	let laid: Laid[];
	let contentHeight: number;
	let flow: WireframeFlow;
	const paths = children.map((_, index) => `${path}.${index}`);
	if (ROWS.has(type)) {
		// A header's or footer's title leads its row as the product name.
		const items: WireframeComponent[] = component.title
			? [{ type: "heading", text: component.title }, ...children]
			: [...children];
		const row = arrangeRow(
			items,
			inner,
			contentWidth,
			gap,
			align,
			component.title ? [`${path}.title`, ...paths] : paths,
		);
		laid = row.laid;
		contentHeight = row.height;
		flow = { axis: "row", gap, spread: row.spread };
	} else if (type === "grid") {
		const grid = arrangeGrid(component, children, inner, contentWidth, gap, paths);
		laid = grid.laid;
		contentHeight = grid.height;
		flow = { axis: "grid", gap, spread: false };
	} else {
		const column = stackColumn(children, inner, contentWidth, gap, align, paths);
		laid = column.laid;
		contentHeight = column.height;
		flow = { axis: "column", gap, spread: false };
	}
	const top = pad.y + (headHeight ? headHeight + titleGap : 0);
	for (const child of laid) {
		child.x += pad.x;
		child.y += top;
	}
	const bar = type === "header" || type === "footer";
	const height = Math.max(
		top + contentHeight + pad.y,
		bar ? context.device.barHeight : 0,
		type === "card" || type === "modal" ? 2 * pad.y : 0,
	);
	if (bar && height > top + contentHeight + pad.y) {
		const shift = Math.round((height - (top + contentHeight + pad.y)) / 2);
		for (const child of laid) child.y += shift;
	}
	return {
		component,
		path,
		width,
		height,
		x: 0,
		y: 0,
		children: laid,
		flow,
		stretch: type === "card" || type === "section" || type === "column" || type === "modal",
		...(title ? { titleHeight: title.height } : {}),
		look: {
			kind: "container",
			title,
			titleSize,
			pad,
			contentWidth,
			close,
			textAlign: inner.textAlign,
		},
	};
}

/**
 * Lay out a line of siblings, then again with every title as tall as the
 * tallest, so the values in a row of cards sit level whatever their titles wrap to.
 */
function layoutLine(lay: (titleHeight?: number) => Laid[]): Laid[] {
	const first = lay();
	const titles = first.flatMap((item) =>
		item.titleHeight === undefined ? [] : [item.titleHeight],
	);
	if (titles.length < 2 || Math.min(...titles) === Math.max(...titles)) return first;
	return lay(Math.max(...titles));
}
