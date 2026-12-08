import { type WireframeComponent } from "../document/wireframe-schemas";
import { estimateTextWidth } from "@sketchi/drawing";
import { BODY, BOX, BULLET, FIELD_PAD, LABEL, SMALL, TAB_PAD } from "./device-metrics";
import { type Box, type Laid, type PlacedItem, type WireframeLook } from "./laid-component";
import { type TextAlign } from "./layout-context";
import { textHeight, type Wrapped } from "./text-metrics";

export interface PlacedText {
	readonly text: Wrapped;
	readonly size: number;
	readonly box: { readonly x: number; readonly y: number; readonly width: number };
	readonly align: TextAlign;
}

export interface MarkPoint {
	readonly x: number;
	readonly y: number;
}

export type ChartMarks =
	| {
			readonly kind: "pie";
			readonly circle: Box;
			readonly slices: readonly (readonly [MarkPoint, MarkPoint])[];
	  }
	| {
			readonly kind: "line";
			readonly plot: Box;
			readonly base: number;
			readonly series: MarkPoint[];
	  }
	| { readonly kind: "bar"; readonly plot: Box; readonly base: number; readonly bars: Box[] };

const BAR_SHARES = [0.45, 0.7, 0.55, 0.85, 0.65, 0.95];

const LINE_SHARES = [0.3, 0.55, 0.45, 0.7, 0.6, 0.85, 0.75];

/** Free text at the top left of its box, or centered across it, stored by its center. */
export function textCenter(placed: PlacedText): MarkPoint {
	const { text, box, align } = placed;
	return {
		x: align === "left" ? box.x + text.width / 2 : box.x + box.width / 2,
		y: box.y + text.height / 2,
	};
}

/** The box a text element is stored with, centered on its point. */
export function textBounds(placed: PlacedText): Box {
	const center = textCenter(placed);
	const width = Math.max(
		1,
		Math.min(placed.text.width, Math.ceil(estimateTextWidth(placed.text.text, placed.size))),
	);
	const height = textHeight(placed.text.text.split("\n").length, placed.size);
	return { x: center.x - width / 2, y: center.y - height / 2, width, height };
}

export function fieldBox(look: Extract<WireframeLook, { kind: "field" }>, box: Box): Box {
	return { x: box.x, y: box.y + look.top, width: box.width, height: look.boxHeight };
}

export function choiceTop(text: Wrapped, box: Box): number {
	return box.y + Math.round((box.height - Math.max(BOX, text.height)) / 2);
}

export function tabItemBox(
	look: Extract<WireframeLook, { kind: "tabs" | "nav" }>,
	box: Box,
	item: PlacedItem,
): Box {
	const offset =
		look.centered && look.kind === "tabs" ? Math.round((box.width - look.used) / 2) : 0;
	return {
		x: box.x + offset + item.box.x,
		y: box.y + item.box.y,
		width: item.box.width,
		height: item.box.height,
	};
}

export function listTops(texts: readonly Wrapped[], box: Box): number[] {
	let y = box.y;
	return texts.map((text) => {
		const top = y;
		y += text.height + 8;
		return top;
	});
}

export function columnLefts(columns: readonly number[], box: Box): number[] {
	let x = box.x;
	return columns.map((column) => {
		const left = x;
		x += column;
		return left;
	});
}

export function recordTops(
	look: Extract<WireframeLook, { kind: "record-table" }>,
	box: Box,
): { readonly top: number; readonly fields: number[] }[] {
	return Array.from({ length: look.rows }, (_, row) => {
		const start = box.y + row * look.recordHeight + 8;
		let top = start;
		return {
			top: start,
			fields: look.fieldHeights.map((fieldHeight) => {
				const at = top;
				top += fieldHeight;
				return at;
			}),
		};
	});
}

function middleOf(
	text: Wrapped,
	size: number,
	box: Box,
	x: number,
	width: number,
	align: TextAlign,
): PlacedText {
	return {
		text,
		size,
		box: { x, y: box.y + Math.round((box.height - text.height) / 2), width },
		align,
	};
}

/** Every free text a component draws, in the order it draws them. */
export function placeTexts(item: Laid, box: Box): PlacedText[] {
	const { component, look } = item;
	switch (look.kind) {
		case "heading":
			return [{ text: look.text, size: look.size, box, align: look.align }];
		case "text":
			return [{ text: look.text, size: BODY, box, align: look.align }];
		case "link": {
			const top = box.y + Math.round((box.height - look.text.height - 3) / 2);
			return [
				{
					text: look.text,
					size: BODY,
					box: { x: box.x, y: top, width: box.width },
					align: look.align,
				},
			];
		}
		case "badge":
			return [middleOf(look.text, SMALL, box, box.x, box.width, "center")];
		case "field":
			return fieldTexts(look, box, component.type === "textarea");
		case "choice":
			return [choiceText(look.text, box)];
		case "toggle":
			return [middleOf(look.text, BODY, box, box.x, look.text.width, "left")];
		case "tabs":
		case "nav":
			return look.placed.map((item) => {
				const at = tabItemBox(look, box, item);
				return middleOf(item.text, BODY, at, at.x + TAB_PAD, at.width - 2 * TAB_PAD, "left");
			});
		case "breadcrumbs":
			return [{ text: look.text, size: LABEL, box, align: "left" }];
		case "icon":
			return look.text
				? [middleOf(look.text, BODY, box, box.x + look.hit + 8, look.text.width, "left")]
				: [];
		case "image":
			return look.label
				? [
						{
							text: look.label,
							size: LABEL,
							box: { x: box.x, y: box.y + (box.height - look.label.height) / 2, width: box.width },
							align: "center",
						},
					]
				: [];
		case "chart":
			return look.label
				? [
						{
							text: look.label,
							size: LABEL,
							box: { x: box.x + 16, y: box.y + 16, width: look.label.width },
							align: "left",
						},
					]
				: [];
		case "column-table":
			return columnHeaderTexts(look, box);
		case "record-table":
			return recordHeaderTexts(look, box);
		case "list": {
			const tops = listTops(look.texts, box);
			return look.texts.map((text, index) => ({
				text,
				size: BODY,
				box: { x: box.x + BULLET + 12, y: tops[index]!, width: text.width },
				align: "left",
			}));
		}
		case "container":
			return containerTexts(look, box, component.type === "modal");
		case "text-lines":
		case "button":
		case "avatar":
		case "divider":
			return [];
	}
}

function choiceText(text: Wrapped, box: Box): PlacedText {
	return {
		text,
		size: BODY,
		box: {
			x: box.x + BOX + 8,
			y: choiceTop(text, box) + Math.round((Math.max(BOX, text.height) - text.height) / 2),
			width: text.width,
		},
		align: "left",
	};
}

function fieldTexts(
	look: Extract<WireframeLook, { kind: "field" }>,
	box: Box,
	textarea: boolean,
): PlacedText[] {
	const { label, text, boxHeight } = look;
	const field = fieldBox(look, box);
	const texts: PlacedText[] = [];
	if (label) texts.push({ text: label, size: LABEL, box, align: "left" });
	if (text)
		texts.push({
			text,
			size: BODY,
			box: {
				x: field.x + FIELD_PAD,
				y: textarea ? field.y + 10 : field.y + Math.round((boxHeight - text.height) / 2),
				width: text.width,
			},
			align: "left",
		});
	return texts;
}

function columnHeaderTexts(
	look: Extract<WireframeLook, { kind: "column-table" }>,
	box: Box,
): PlacedText[] {
	const lefts = columnLefts(look.columns, box);
	return look.texts.map((text, index) => ({
		text,
		size: LABEL,
		box: {
			x: lefts[index]! + FIELD_PAD,
			y: box.y + Math.round((look.headHeight - text.height) / 2),
			width: text.width,
		},
		align: "left",
	}));
}

function recordHeaderTexts(
	look: Extract<WireframeLook, { kind: "record-table" }>,
	box: Box,
): PlacedText[] {
	return recordTops(look, box).flatMap(({ fields }) =>
		look.texts.map((text, index) => ({
			text,
			size: LABEL,
			box: {
				x: box.x + FIELD_PAD,
				y: fields[index]! + Math.round((look.fieldHeights[index]! - text.height) / 2),
				width: text.width,
			},
			align: "left" as const,
		})),
	);
}

function containerTexts(
	look: Extract<WireframeLook, { kind: "container" }>,
	box: Box,
	modal: boolean,
): PlacedText[] {
	const { title, titleSize, pad, contentWidth, close, textAlign } = look;
	const texts: PlacedText[] = [];
	if (title)
		texts.push({
			text: title,
			size: titleSize,
			box: { x: box.x + pad.x, y: box.y + pad.y, width: close ? contentWidth - 32 : contentWidth },
			align: textAlign,
		});
	if (modal) {
		const mark = close!;
		texts.push({
			text: mark,
			size: 20,
			box: { x: box.x + box.width - pad.x - mark.width, y: box.y + pad.y, width: mark.width },
			align: "left",
		});
	}
	return texts;
}

export function placeChart(
	kind: NonNullable<WireframeComponent["kind"]>,
	look: Extract<WireframeLook, { kind: "chart" }>,
	box: Box,
): ChartMarks {
	const plot: Box = {
		x: box.x + 24,
		y: box.y + 16 + look.head,
		width: box.width - 48,
		height: look.plotHeight,
	};
	if (kind === "pie") return pieMarks(plot);
	const base = plot.y + plot.height;
	if (kind === "line") {
		const step = (plot.width - 16) / (LINE_SHARES.length - 1);
		return {
			kind,
			plot,
			base,
			series: LINE_SHARES.map((share, index) => ({
				x: plot.x + 8 + step * index,
				y: base - 8 - (plot.height - 16) * share,
			})),
		};
	}
	const slot = (plot.width - 16) / BAR_SHARES.length;
	return {
		kind: "bar",
		plot,
		base,
		bars: BAR_SHARES.map((share) => Math.round((plot.height - 8) * share)).map(
			(barHeight, index) => ({
				x: Math.round(plot.x + 8 + slot * index + slot * 0.2),
				y: base - barHeight,
				width: Math.max(4, Math.round(slot * 0.6)),
				height: barHeight,
			}),
		),
	};
}

function pieMarks(plot: Box): ChartMarks {
	const size = Math.min(plot.width, plot.height);
	const circle: Box = {
		x: plot.x + (plot.width - size) / 2,
		y: plot.y,
		width: size,
		height: size,
	};
	const cx = circle.x + size / 2;
	const cy = circle.y + size / 2;
	return {
		kind: "pie",
		circle,
		slices: [-90, 40, 150].map((degrees) => {
			const angle = (degrees * Math.PI) / 180;
			return [
				{ x: cx, y: cy },
				{ x: cx + (size / 2) * Math.cos(angle), y: cy + (size / 2) * Math.sin(angle) },
			] as const;
		}),
	};
}
