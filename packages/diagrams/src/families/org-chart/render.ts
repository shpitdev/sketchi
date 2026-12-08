import type { OrgChartDiagram } from "./document";
import {
	CANVAS_SPEC_VERSION,
	SKETCHI_DIAGRAM_PALETTE,
	tint,
	type CanvasConnectorElement as ArrowSceneElement,
	type CanvasFrameElement as FrameSceneElement,
	type CanvasShapeElement as NodeSceneElement,
	type CanvasElement as SceneElement,
	type CanvasTextElement as TextSceneElement,
	type CanvasSpec,
} from "@sketchi/drawing";
import type { PlacedCard } from "./layout/cards";
import type { DottedRoute, PlacedFrame, PlacedLink } from "./layout/dotted-routes";
import { layoutOrgChartDiagram } from "./layout/placed-chart";
import type { OrgPoint } from "./layout/tree";

/** Solid reporting lines; dotted-line reports in their own color, dashed, with a head at the second manager. */
const LINE_COLOR = "#857b6f";
const DOTTED_COLOR = "#6250d6";
const DETAIL_COLOR = "#5f574c";

/**
 * Render an org chart top-down: one card per person with their name, title
 * and department, managers above the reports their bus line feeds, many leaf
 * reports stacked in one or two columns, assistants beside their manager,
 * dotted-line reports dashed with a head at the second manager, and, when
 * grouping, each department below the top in a region of its own.
 */
export function renderOrgChartDiagram(diagram: OrgChartDiagram): CanvasSpec {
	const placed = layoutOrgChartDiagram(diagram);
	const background = diagram.style.backgroundColor;
	const drawn = placed.cards.map((card) => cardElements(card, background));
	const elements: SceneElement[] = [
		...placed.frames.map(frameElement),
		...placed.links.map(linkElement),
		...placed.dotted.map(dottedArrowElement),
		...drawn.flatMap((card) => card.nodes),
		...drawn.flatMap((card) => card.texts),
		...placed.dotted.flatMap(dottedLabelElements),
	];
	return {
		kind: "canvas",
		version: CANVAS_SPEC_VERSION,
		diagramId: diagram.id,
		title: diagram.title,
		width: placed.width,
		height: placed.height,
		accentColor: diagram.style.accentColor,
		backgroundColor: background,
		elements,
		layers: [],
		layouts: [],
		zOrder: elements.map((element) => element.id),
	};
}

function frameElement(frame: PlacedFrame): FrameSceneElement {
	return {
		type: "frame",
		id: frame.id,
		name: frame.name,
		x: frame.x,
		y: frame.y,
		width: frame.width,
		height: frame.height,
	};
}

function linkElement(link: PlacedLink): ArrowSceneElement {
	return {
		type: "arrow",
		id: `edge:${link.report}`,
		edgeId: link.report,
		sourceNodeId: link.manager,
		targetNodeId: link.report,
		points: link.points as [OrgPoint, ...OrgPoint[]],
		startArrowhead: null,
		endArrowhead: null,
		strokeColor: LINE_COLOR,
		strokeWidth: 2,
		roughness: 0,
		...(link.frameId ? { frameId: link.frameId } : {}),
	};
}

function dottedArrowElement({ line, points }: DottedRoute): ArrowSceneElement {
	return {
		type: "arrow",
		id: `edge:dotted:${line.id}`,
		edgeId: `dotted:${line.id}`,
		sourceNodeId: line.report,
		targetNodeId: line.manager,
		points: points as [OrgPoint, ...OrgPoint[]],
		startArrowhead: null,
		endArrowhead: "arrow",
		strokeColor: DOTTED_COLOR,
		strokeStyle: "dashed",
		strokeWidth: 2,
		roughness: 0,
	};
}

function dottedLabelElements({ line, label }: DottedRoute): TextSceneElement[] {
	if (label === undefined) return [];
	return [
		{
			type: "text",
			id: `text:dotted:${line.id}`,
			x: label.x,
			y: label.y,
			text: label.text,
			fontSize: label.fontSize,
			lineHeight: label.lineHeight,
			maxWidth: label.maxWidth,
			textColor: DOTTED_COLOR,
		},
	];
}

/** A card's outline, its name and details, and its avatar, grouped so they move as one. */
function cardElements(
	card: PlacedCard,
	background: string,
): { nodes: NodeSceneElement[]; texts: TextSceneElement[] } {
	const { person, box, bound, nameAbove } = card;
	const composition = {
		groupIds: [`person:${person.id}`],
		...(card.frameId ? { frameId: card.frameId } : {}),
	};
	const outline: NodeSceneElement = {
		type: "node",
		id: `node:${person.id}`,
		nodeId: person.id,
		kind: person.assistant ? "assistant" : "person",
		shape: "rectangle",
		x: box.x,
		y: box.y,
		width: box.width,
		height: box.height,
		label: person.name,
		strokeColor: card.color,
		strokeWidth: 2,
		fillColor: tint(card.color, background, 0.13),
		fillStyle: "solid",
		...composition,
	};
	const nodes = [outline];
	if (card.avatar)
		nodes.push({
			type: "node",
			id: `node:${person.id}:avatar`,
			nodeId: `${person.id}:avatar`,
			kind: "avatar",
			shape: "ellipse",
			x: card.avatar.box.x,
			y: card.avatar.box.y,
			width: card.avatar.box.width,
			height: card.avatar.box.height,
			label: card.avatar.initials,
			strokeColor: card.color,
			strokeWidth: 1,
			fillColor: tint(card.color, background, 0.32),
			fillStyle: "solid",
			...composition,
		});
	const texts: TextSceneElement[] = [
		{
			type: "text",
			id: `label:${person.id}`,
			containerId: outline.id,
			x: bound.x,
			y: bound.y,
			text: bound.text,
			fontSize: bound.fontSize,
			lineHeight: bound.lineHeight,
			maxWidth: bound.maxWidth,
			...(bound.verticalAlign ? { verticalAlign: bound.verticalAlign } : {}),
			textColor: bound.role === "details" ? DETAIL_COLOR : SKETCHI_DIAGRAM_PALETTE.ink,
			...composition,
		},
	];
	if (nameAbove)
		texts.push({
			type: "text",
			id: `text:${person.id}:name`,
			x: nameAbove.x,
			y: nameAbove.y,
			text: nameAbove.text,
			fontSize: nameAbove.fontSize,
			lineHeight: nameAbove.lineHeight,
			maxWidth: nameAbove.maxWidth,
			textColor: SKETCHI_DIAGRAM_PALETTE.ink,
			...composition,
		});
	return { nodes, texts };
}
