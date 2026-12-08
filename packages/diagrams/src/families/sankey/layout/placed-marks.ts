import { type SankeyDiagram } from "../document";
import { round, type SankeyLayoutBand, type SankeyLayoutNode } from "./bars-and-bands";
import { frameSankeyCanvas } from "./canvas-frame";
import { polygonBounds, type Point, type SankeyBox } from "./geometry";
import { type SankeyText } from "./label-text";
import { type SankeyLayout } from "./sankey-layout";

export interface PlacedText {
	readonly text: string;
	readonly fontSize: number;
	readonly maxWidth: number;
	readonly align: SankeyText["align"];
	readonly x: number;
	readonly y: number;
}

interface PlacedBox {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

interface PlacedBand {
	readonly source: string;
	readonly target: string;
	readonly value: number;
	readonly color: string;
	readonly box: PlacedBox;
	readonly outline: readonly Point[];
	readonly leader?: readonly [Point, Point];
	readonly text: PlacedText;
}

interface PlacedNode {
	readonly id: string;
	readonly label: string;
	readonly color: string;
	readonly bar: PlacedBox;
	readonly labelBackground?: PlacedBox;
	readonly text: PlacedText;
}

export interface PlacedSankey {
	readonly bands: readonly PlacedBand[];
	readonly nodes: readonly PlacedNode[];
	readonly title: PlacedText;
	readonly width: number;
	readonly height: number;
}

function placeText(text: SankeyText, offset: Point): PlacedText {
	const { box } = text;
	return {
		text: text.text,
		fontSize: text.fontSize,
		maxWidth: text.width,
		align: text.align,
		x: round(round((box.left + box.right) / 2) + offset.x),
		y: round(round((box.top + box.bottom) / 2) + offset.y),
	};
}

function placePoint(point: Point, offset: Point): Point {
	return { x: round(point.x + offset.x), y: round(point.y + offset.y) };
}

function placeBand(band: SankeyLayoutBand, offset: Point): PlacedBand {
	const bounds = polygonBounds(band.points);
	return {
		source: band.source,
		target: band.target,
		value: band.value,
		color: band.color,
		box: {
			x: round(round(bounds.left) + offset.x),
			y: round(round(bounds.top) + offset.y),
			width: round(Math.max(bounds.right - bounds.left, 0.5)),
			height: round(Math.max(bounds.bottom - bounds.top, 0.5)),
		},
		outline: band.points.map((point) => ({
			x: round(point.x - bounds.left),
			y: round(point.y - bounds.top),
		})),
		...(band.leader
			? { leader: [placePoint(band.leader[0], offset), placePoint(band.leader[1], offset)] }
			: {}),
		text: placeText(band.text, offset),
	};
}

function placeLabelBackground(knockout: SankeyBox, offset: Point): PlacedBox {
	return {
		x: round(round(knockout.left) + offset.x),
		y: round(round(knockout.top) + offset.y),
		width: round(knockout.right - knockout.left),
		height: round(knockout.bottom - knockout.top),
	};
}

function placeNode(node: SankeyLayoutNode, offset: Point): PlacedNode {
	return {
		id: node.id,
		label: node.label,
		color: node.color,
		bar: {
			x: round(node.x + offset.x),
			y: round(node.y + offset.y),
			width: node.width,
			height: node.height,
		},
		...(node.knockout ? { labelBackground: placeLabelBackground(node.knockout, offset) } : {}),
		text: placeText(node.text, offset),
	};
}

export function placeSankeyMarks(diagram: SankeyDiagram, layout: SankeyLayout): PlacedSankey {
	const frame = frameSankeyCanvas(diagram.title, layout.nodes, layout.bands);
	return {
		bands: layout.bands.map((band) => placeBand(band, frame.offset)),
		nodes: layout.nodes.map((node) => placeNode(node, frame.offset)),
		title: placeText(frame.title, frame.offset),
		width: frame.width,
		height: frame.height,
	};
}
