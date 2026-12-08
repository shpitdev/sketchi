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
import { placeSankeyMarks, type PlacedSankey, type PlacedText } from "./layout/placed-marks";
import { layoutSankeyDiagram } from "./layout/sankey-layout";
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

function textElement(id: string, text: PlacedText, groupIds: string[]): TextSceneElement {
	return {
		type: "text",
		id,
		x: text.x,
		y: text.y,
		text: text.text,
		fontSize: text.fontSize,
		lineHeight: SANKEY_LINE_HEIGHT,
		maxWidth: text.maxWidth,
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

function bandElements(diagram: SankeyDiagram, marks: PlacedSankey, layers: SceneLayers): void {
	const labelOf = new Map(diagram.nodes.map((node) => [node.id, node.label]));
	const flowParts = unitParts(diagram.unit);
	for (const band of marks.bands) {
		const nodeId = sankeyLinkId(band.source, band.target);
		const { outline } = band;
		layers.back.push({
			type: "node",
			id: `node:${nodeId}`,
			nodeId,
			rendererRole: SANKEY_MARK_ROLE,
			shape: "polygon",
			points: [outline[0]!, outline[1]!, outline[2]!, ...outline.slice(3)],
			x: band.box.x,
			y: band.box.y,
			width: band.box.width,
			height: band.box.height,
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
				points: [band.leader[0], band.leader[1]],
				strokeColor: LEADER_INK,
				strokeWidth: 1,
				roughness: 0,
				groupIds: [nodeId],
			} satisfies LineSceneElement);
		layers.front.push(textElement(`text:${nodeId}`, band.text, [nodeId]));
	}
}

function nodeElements(diagram: SankeyDiagram, marks: PlacedSankey, layers: SceneLayers): void {
	for (const node of marks.nodes) {
		const nodeId = sankeyNodeId(node.id);
		if (node.labelBackground) {
			// Paper behind a middle column's label, so its own bands' edges fade under the text.
			const knockoutId = `sankey:knockout:${node.id}`;
			layers.middle.push({
				type: "node",
				id: `node:${knockoutId}`,
				nodeId: knockoutId,
				rendererRole: SANKEY_MARK_ROLE,
				shape: "rectangle",
				x: node.labelBackground.x,
				y: node.labelBackground.y,
				width: node.labelBackground.width,
				height: node.labelBackground.height,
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
			x: node.bar.x,
			y: node.bar.y,
			width: node.bar.width,
			height: node.bar.height,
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

/** Draw placed Sankey marks: bands behind, bars over them, then every label. */
function sankeySceneFromMarks(diagram: SankeyDiagram, marks: PlacedSankey): CanvasSpec {
	const layers: SceneLayers = { back: [], middle: [], front: [] };
	bandElements(diagram, marks, layers);
	nodeElements(diagram, marks, layers);
	layers.front.push(textElement("sankey:title", marks.title, []));
	const elements = [...layers.back, ...layers.middle, ...layers.front];
	return {
		kind: "canvas",
		version: CANVAS_SPEC_VERSION,
		diagramId: diagram.id,
		title: diagram.title,
		width: marks.width,
		height: marks.height,
		accentColor: diagram.style.accentColor,
		backgroundColor: diagram.style.backgroundColor,
		elements,
		layers: [],
		layouts: [],
		zOrder: elements.map((element) => element.id),
	};
}

export function renderSankeyDiagram(diagram: SankeyDiagram): CanvasSpec {
	return sankeySceneFromMarks(diagram, placeSankeyMarks(diagram, layoutSankeyDiagram(diagram)));
}
