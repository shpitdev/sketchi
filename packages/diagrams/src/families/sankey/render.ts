import { type SankeyDiagram } from "./document";
import {
	CANVAS_SPEC_VERSION,
	SKETCHI_DIAGRAM_PALETTE,
	type CanvasLineElement as LineSceneElement,
	type CanvasShapeElement as NodeSceneElement,
	type CanvasElement as SceneElement,
	type CanvasTextElement as TextSceneElement,
	type CanvasSpec,
} from "@sketchi/drawing";

import { formatValue, unitParts } from "../chart/layout/value-scale";
import { polygonBounds, type Point } from "./layout/geometry";
import { type SankeyText } from "./layout/label-text";
import { layoutSankeyDiagram, type SankeyLayout } from "./layout/sankey-layout";
import { SANKEY_LINE_HEIGHT } from "./layout/sankey-metrics";

const SANKEY_MARK_ROLE = "sankey-mark";

/** A Sankey mark keeps its role only while it still reads as one: an unlabeled shape on its Sankey id. */
export function isStructurallyValidSankeyMark(element: {
	readonly id: string;
	readonly nodeId: string;
	readonly icon?: unknown;
}): boolean {
	return (
		element.nodeId.startsWith("sankey:") &&
		element.id === `node:${element.nodeId}` &&
		element.icon === undefined
	);
}

const INK = SKETCHI_DIAGRAM_PALETTE.ink;
const LEADER_INK = SKETCHI_DIAGRAM_PALETTE.muted;
/** Bands are translucent so overlaps read and the bars stay the strongest marks. */
const BAND_OPACITY = 45;
/** Paper behind a middle label lets its bands show faintly through, so they still leave the bar. */
const KNOCKOUT_OPACITY = 75;

/** Scene ids of a node's bar and label and of a flow's band and value. */
const sankeyNodeId = (id: string) => `sankey:node:${id}`;
const sankeyLinkId = (source: string, target: string) => `sankey:link:${source}:${target}`;

function round(value: number): number {
	return Math.round(value * 100) / 100;
}

function textElement(id: string, text: SankeyText, groupIds: string[]): TextSceneElement {
	const { box } = text;
	return {
		type: "text",
		id,
		x: round((box.left + box.right) / 2),
		y: round((box.top + box.bottom) / 2),
		text: text.text,
		fontSize: text.fontSize,
		lineHeight: SANKEY_LINE_HEIGHT,
		maxWidth: text.width,
		textAlign: text.align,
		textColor: INK,
		groupIds,
	};
}

interface SceneLayers {
	readonly back: SceneElement[];
	readonly middle: SceneElement[];
	readonly front: SceneElement[];
}

function bandElements(diagram: SankeyDiagram, layout: SankeyLayout, layers: SceneLayers): void {
	const labelOf = new Map(diagram.nodes.map((node) => [node.id, node.label]));
	const flowParts = unitParts(diagram.unit);
	for (const band of layout.bands) {
		const nodeId = sankeyLinkId(band.source, band.target);
		const bounds = polygonBounds(band.points);
		const relative = band.points.map((point) => ({
			x: round(point.x - bounds.left),
			y: round(point.y - bounds.top),
		}));
		layers.back.push({
			type: "node",
			id: `node:${nodeId}`,
			nodeId,
			rendererRole: SANKEY_MARK_ROLE,
			shape: "polygon",
			points: [relative[0]!, relative[1]!, relative[2]!, ...relative.slice(3)],
			x: round(bounds.left),
			y: round(bounds.top),
			width: round(Math.max(bounds.right - bounds.left, 0.5)),
			height: round(Math.max(bounds.bottom - bounds.top, 0.5)),
			label: `${labelOf.get(band.source)} → ${labelOf.get(band.target)}: ${formatValue(band.value, flowParts)}`,
			fillColor: band.color,
			fillStyle: "solid",
			strokeColor: band.color,
			strokeWidth: 1,
			roughness: 0,
			opacity: BAND_OPACITY,
			groupIds: [nodeId],
		} satisfies NodeSceneElement);
		if (band.leader)
			layers.middle.push({
				type: "line",
				id: `leader:${nodeId}`,
				points: [
					{ x: band.leader[0].x, y: band.leader[0].y },
					{ x: band.leader[1].x, y: band.leader[1].y },
				],
				strokeColor: LEADER_INK,
				strokeWidth: 1,
				roughness: 0,
				groupIds: [nodeId],
			} satisfies LineSceneElement);
		layers.front.push(textElement(`text:${nodeId}`, band.text, [nodeId]));
	}
}

function nodeElements(diagram: SankeyDiagram, layout: SankeyLayout, layers: SceneLayers): void {
	for (const node of layout.nodes) {
		const nodeId = sankeyNodeId(node.id);
		if (node.knockout) {
			// Paper behind a middle column's label, so its own bands' edges fade under the text.
			const knockoutId = `sankey:knockout:${node.id}`;
			layers.middle.push({
				type: "node",
				id: `node:${knockoutId}`,
				nodeId: knockoutId,
				rendererRole: SANKEY_MARK_ROLE,
				shape: "rectangle",
				x: round(node.knockout.left),
				y: round(node.knockout.top),
				width: round(node.knockout.right - node.knockout.left),
				height: round(node.knockout.bottom - node.knockout.top),
				// Never drawn. A scene node's label must not be empty, or clients reject the scene.
				label: `${node.label} label background`,
				fillColor: diagram.style.backgroundColor,
				fillStyle: "solid",
				strokeColor: diagram.style.backgroundColor,
				strokeWidth: 1,
				roughness: 0,
				opacity: KNOCKOUT_OPACITY,
				groupIds: [nodeId],
			} satisfies NodeSceneElement);
		}
		layers.middle.push({
			type: "node",
			id: `node:${nodeId}`,
			nodeId,
			rendererRole: SANKEY_MARK_ROLE,
			shape: "rectangle",
			x: node.x,
			y: node.y,
			width: node.width,
			height: node.height,
			label: node.label,
			fillColor: node.color,
			fillStyle: "solid",
			strokeColor: node.color,
			strokeWidth: 1,
			roughness: 0,
			groupIds: [nodeId],
		} satisfies NodeSceneElement);
		layers.front.push(textElement(`text:${nodeId}`, node.text, [nodeId]));
	}
}

function shiftedElements(layers: SceneLayers, offset: Point): SceneElement[] {
	return [...layers.back, ...layers.middle, ...layers.front].map((element): SceneElement => {
		if (element.type === "node" || element.type === "text")
			return { ...element, x: round(element.x + offset.x), y: round(element.y + offset.y) };
		if (element.type === "line") {
			const [first, second, ...rest] = element.points.map((point) => ({
				x: round(point.x + offset.x),
				y: round(point.y + offset.y),
			}));
			return { ...element, points: [first!, second!, ...rest] };
		}
		return element;
	});
}

/** Draw a laid-out Sankey diagram: bands behind, bars over them, then every label. */
function sankeySceneFromLayout(diagram: SankeyDiagram, layout: SankeyLayout): CanvasSpec {
	const layers: SceneLayers = { back: [], middle: [], front: [] };
	bandElements(diagram, layout, layers);
	nodeElements(diagram, layout, layers);
	layers.front.push(textElement("sankey:title", layout.frame.title, []));
	const elements = shiftedElements(layers, layout.frame.offset);
	return {
		kind: "canvas",
		version: CANVAS_SPEC_VERSION,
		diagramId: diagram.id,
		title: diagram.title,
		width: layout.frame.width,
		height: layout.frame.height,
		accentColor: diagram.style.accentColor,
		backgroundColor: diagram.style.backgroundColor,
		elements,
		layers: [],
		layouts: [],
		zOrder: elements.map((element) => element.id),
	};
}

export function renderSankeyDiagram(diagram: SankeyDiagram): CanvasSpec {
	return sankeySceneFromLayout(diagram, layoutSankeyDiagram(diagram));
}
