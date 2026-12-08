import { estimateTextWidth, wrapTextToWidth } from "@sketchi/drawing";
import { type SankeyLayoutBand, type SankeyLayoutNode } from "./bars-and-bands";
import { polygonBounds, type Point, type SankeyBox } from "./geometry";
import { type SankeyText } from "./label-text";
import { SANKEY_LINE_HEIGHT } from "./sankey-metrics";

const PADDING = 40;
const TITLE_FONT = 20;
const TITLE_GAP = 20;

export interface SankeyCanvasFrame {
	readonly title: SankeyText;
	readonly offset: Point;
	readonly width: number;
	readonly height: number;
}

function contentBounds(
	nodes: readonly SankeyLayoutNode[],
	bands: readonly SankeyLayoutBand[],
): SankeyBox {
	const boxes: SankeyBox[] = [
		...nodes.flatMap((node) => [
			{ left: node.x, top: node.y, right: node.x + node.width, bottom: node.y + node.height },
			node.text.box,
			...(node.knockout ? [node.knockout] : []),
		]),
		...bands.flatMap((band) => [polygonBounds(band.points), band.text.box]),
		...bands.flatMap((band) => (band.leader ? [polygonBounds(band.leader)] : [])),
	];
	return boxes.reduce(
		(all, box) => ({
			left: Math.min(all.left, box.left),
			top: Math.min(all.top, box.top),
			right: Math.max(all.right, box.right),
			bottom: Math.max(all.bottom, box.bottom),
		}),
		{ left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity },
	);
}

function placeTitle(title: string, content: SankeyBox): SankeyText {
	const text = wrapTextToWidth(title, Math.max(content.right - content.left, 360), TITLE_FONT);
	const lines = text.split("\n");
	const width = Math.ceil(
		lines.reduce(
			(widest, line) => Math.max(widest, estimateTextWidth(line, TITLE_FONT)),
			-Infinity,
		),
	);
	const height = Math.ceil(lines.length * TITLE_FONT * SANKEY_LINE_HEIGHT);
	return {
		text,
		fontSize: TITLE_FONT,
		width,
		height,
		align: "left",
		box: {
			left: content.left,
			top: content.top - TITLE_GAP - height,
			right: content.left + width,
			bottom: content.top - TITLE_GAP,
		},
	};
}

export function frameSankeyCanvas(
	title: string,
	nodes: readonly SankeyLayoutNode[],
	bands: readonly SankeyLayoutBand[],
): SankeyCanvasFrame {
	const content = contentBounds(nodes, bands);
	const placedTitle = placeTitle(title, content);
	const left = content.left;
	const right = Math.max(content.right, content.left + placedTitle.width);
	const titleTop = placedTitle.box.top;
	return {
		title: placedTitle,
		offset: { x: PADDING - left, y: PADDING - titleTop },
		width: Math.ceil(right - left + PADDING * 2),
		height: Math.ceil(content.bottom - titleTop + PADDING * 2),
	};
}
