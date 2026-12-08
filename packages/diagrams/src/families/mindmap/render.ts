import { type Mindmap } from "./document";
import { layoutMindmapDiagram, type MindmapTopicLayout } from "./layout";
import {
	CANVAS_SPEC_VERSION,
	tint,
	CHART_SERIES_COLORS,
	type CanvasConnectorElement as ArrowSceneElement,
	type CanvasShapeElement as NodeSceneElement,
	type CanvasTextElement as TextSceneElement,
	type CanvasSpec,
} from "@sketchi/drawing";

const STROKE_WIDTHS = [2, 2, 1] as const;
const FILL_SHARES = [0.18, 0.16, 0.06] as const;

function strokeWidth(depth: number) {
	return STROKE_WIDTHS[Math.min(depth, STROKE_WIDTHS.length - 1)]!;
}

/**
 * Render a mindmap around its central topic: main branches balanced on both
 * sides in clockwise order, each subtree in its own color, joined by curves,
 * with label size stepping down from the center.
 */
export function renderMindmap(diagram: Mindmap): CanvasSpec {
	const layout = layoutMindmapDiagram(diagram);
	const accent = diagram.style.accentColor;
	const background = diagram.style.backgroundColor;
	const colorOf = ({ branch }: MindmapTopicLayout) =>
		branch === undefined ? accent : CHART_SERIES_COLORS[branch.index % CHART_SERIES_COLORS.length]!;
	// Each main branch moves as one group in Excalidraw.
	const groupsOf = ({ branch }: MindmapTopicLayout) =>
		branch === undefined ? {} : { groupIds: [`branch:${branch.id}`] };
	const nodes = layout.topics.map((topic): NodeSceneElement => {
		const share = FILL_SHARES[topic.depth];
		return {
			type: "node",
			id: `node:${topic.id}`,
			nodeId: topic.id,
			kind: topic.depth === 0 ? "root" : "topic",
			shape: topic.shape,
			x: topic.x,
			y: topic.y,
			width: topic.width,
			height: topic.height,
			label: topic.label.text,
			strokeColor: colorOf(topic),
			strokeWidth: strokeWidth(topic.depth),
			...(share === undefined
				? {}
				: { fillColor: tint(colorOf(topic), background, share), fillStyle: "solid" as const }),
			...groupsOf(topic),
		};
	});
	const labels = layout.topics.map((topic): TextSceneElement => ({
		type: "text",
		id: `label:${topic.id}`,
		containerId: `node:${topic.id}`,
		x: topic.label.x,
		y: topic.label.y,
		text: topic.label.text,
		fontSize: topic.label.fontSize,
		maxWidth: topic.label.maxWidth,
		...groupsOf(topic),
	}));
	const arrows = layout.topics.flatMap((topic): ArrowSceneElement[] => {
		if (topic.connector === undefined) return [];
		const edgeId = topic.id.replace(/^topic-/, "branch-");
		const { parentId, points } = topic.connector;
		return [
			{
				type: "arrow",
				id: `edge:${edgeId}`,
				edgeId,
				sourceNodeId: parentId,
				targetNodeId: topic.id,
				points,
				...(points.length > 2 ? { curved: true } : {}),
				endArrowhead: null,
				strokeColor: colorOf(topic),
				strokeWidth: topic.depth === 1 ? 4 : 2,
				// A curve from the center belongs to no branch, so moving a branch stretches it.
				...(topic.depth === 1 ? {} : groupsOf(topic)),
			},
		];
	});
	return {
		kind: "canvas",
		version: CANVAS_SPEC_VERSION,
		diagramId: diagram.id,
		title: diagram.title,
		width: layout.width,
		height: layout.height,
		accentColor: accent,
		backgroundColor: background,
		elements: [...arrows, ...nodes, ...labels],
		layers: [],
		layouts: [],
		zOrder: [...arrows, ...nodes, ...labels].map((element) => element.id),
	};
}
