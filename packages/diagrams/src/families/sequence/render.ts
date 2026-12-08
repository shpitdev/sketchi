import {
	CANVAS_SPEC_VERSION,
	type CanvasConnectorElement as ArrowSceneElement,
	type CanvasShapeElement as NodeSceneElement,
	type CanvasTextElement as TextSceneElement,
	type CanvasSpec,
} from "@sketchi/drawing";
import { SEQUENCE_LIFELINE_SUFFIX, type SequenceDiagram, sequenceLifelineId } from "./document";
import {
	ACTIVATION_NEST_OFFSET,
	ACTIVATION_WIDTH,
	LIFELINE_BOTTOM_GAP,
	LIFELINE_WIDTH,
	layoutSequenceDiagram,
	MESSAGE_TOP_GAP,
	type SequenceBarLayout,
	type SequenceMessageLayout,
	type SequenceParticipantLayout,
	type SequenceText,
} from "./layout";

const LAYOUT_ALIGNMENT_EPSILON = 0.01;

const SEQUENCE_LIFELINE_ROLE = "sequence-lifeline";
const SEQUENCE_ACTIVATION_ROLE = "sequence-activation";

interface SequenceLifelineStructureNode {
	readonly type: "node";
	readonly id: string;
	readonly nodeId: string;
	readonly shape: string;
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

interface SequenceLifelineStructureScene {
	readonly elements: readonly (
		| SequenceLifelineStructureNode
		| {
				readonly type: "arrow" | "frame" | "icon" | "line" | "text";
				readonly id: string;
		  }
	)[];
}

export function isStructurallyValidSequenceLifeline(
	scene: SequenceLifelineStructureScene,
	element: SequenceLifelineStructureNode,
): boolean {
	const suffix = SEQUENCE_LIFELINE_SUFFIX;
	if (
		!element.nodeId.endsWith(suffix) ||
		element.id !== `node:${element.nodeId}` ||
		element.shape !== "rectangle" ||
		element.width !== LIFELINE_WIDTH ||
		element.height < MESSAGE_TOP_GAP + LIFELINE_BOTTOM_GAP
	) {
		return false;
	}

	const participantId = element.nodeId.slice(0, -suffix.length);
	if (participantId.length === 0) {
		return false;
	}
	const header = scene.elements.find(
		(candidate): candidate is SequenceLifelineStructureNode =>
			candidate.type === "node" &&
			candidate.id === `node:${participantId}` &&
			candidate.nodeId === participantId,
	);
	if (!header) {
		return false;
	}

	return (
		Math.abs(element.x + element.width / 2 - (header.x + header.width / 2)) <=
			LAYOUT_ALIGNMENT_EPSILON && element.y >= header.y + header.height - LAYOUT_ALIGNMENT_EPSILON
	);
}

/**
 * An activation bar keeps its renderer role only while it still reads as one:
 * a bar of the renderer's width on its own lifeline, offset by whole nesting
 * steps and by no more steps than that lifeline has bars.
 */
export function isStructurallyValidSequenceActivation(
	scene: SequenceLifelineStructureScene,
	element: SequenceLifelineStructureNode,
): boolean {
	const marker = `${SEQUENCE_LIFELINE_SUFFIX}:activation:`;
	const markerIndex = element.nodeId.indexOf(marker);
	if (
		markerIndex <= 0 ||
		markerIndex + marker.length === element.nodeId.length ||
		element.id !== `node:${element.nodeId}` ||
		element.shape !== "rectangle" ||
		element.width !== ACTIVATION_WIDTH
	) {
		return false;
	}
	const lifelineNodeId = element.nodeId.slice(0, markerIndex + SEQUENCE_LIFELINE_SUFFIX.length);
	const lifeline = scene.elements.find(
		(candidate): candidate is SequenceLifelineStructureNode =>
			candidate.type === "node" &&
			candidate.id === `node:${lifelineNodeId}` &&
			candidate.nodeId === lifelineNodeId,
	);
	if (!lifeline || !isStructurallyValidSequenceLifeline(scene, lifeline)) {
		return false;
	}
	const lifelineCenter = lifeline.x + lifeline.width / 2;
	const depth = (element.x - (lifelineCenter - ACTIVATION_WIDTH / 2)) / ACTIVATION_NEST_OFFSET;
	const barsOnLifeline = scene.elements.filter(
		(candidate) =>
			candidate.type === "node" && candidate.nodeId.startsWith(`${lifelineNodeId}:activation:`),
	).length;
	return (
		depth >= -LAYOUT_ALIGNMENT_EPSILON &&
		Math.abs(depth - Math.round(depth)) <= LAYOUT_ALIGNMENT_EPSILON &&
		Math.round(depth) < barsOnLifeline &&
		element.y >= lifeline.y - LAYOUT_ALIGNMENT_EPSILON &&
		element.y + element.height <= lifeline.y + lifeline.height + LAYOUT_ALIGNMENT_EPSILON
	);
}

function headerElement({
	participant,
	header,
	headerIcon,
	headerLabel,
}: SequenceParticipantLayout): NodeSceneElement {
	return {
		type: "node",
		id: `node:${participant.id}`,
		nodeId: participant.id,
		...(participant.kind ? { kind: participant.kind } : {}),
		...(headerIcon ? { icon: headerIcon } : {}),
		shape: "rectangle",
		x: header.x,
		y: header.y,
		width: header.width,
		height: header.height,
		label: headerLabel.text,
	};
}

function headerLabelElement({
	participant,
	headerLabel,
}: SequenceParticipantLayout): TextSceneElement {
	return {
		type: "text",
		id: `label:${participant.id}`,
		containerId: `node:${participant.id}`,
		x: headerLabel.x,
		y: headerLabel.y,
		text: headerLabel.text,
		fontSize: headerLabel.fontSize,
		maxWidth: headerLabel.maxWidth,
		// The logo sits at the top of the header; the label stacks beneath it.
		...(participant.icon ? { verticalAlign: "bottom" as const } : {}),
	};
}

function lifelineElement(
	diagram: SequenceDiagram,
	{ participant, lifeline }: SequenceParticipantLayout,
): NodeSceneElement {
	return {
		type: "node",
		id: `node:${sequenceLifelineId(participant.id)}`,
		nodeId: sequenceLifelineId(participant.id),
		rendererRole: SEQUENCE_LIFELINE_ROLE,
		shape: "rectangle",
		fillColor: diagram.style.backgroundColor,
		strokeColor: diagram.style.accentColor,
		x: lifeline.x,
		y: lifeline.y,
		width: lifeline.width,
		height: lifeline.height,
		label: `${participant.label} lifeline`,
	};
}

function barElement(
	diagram: SequenceDiagram,
	participantLabels: ReadonlyMap<string, string>,
	{ participantId, nodeId, box }: SequenceBarLayout,
): NodeSceneElement {
	return {
		type: "node",
		id: `node:${nodeId}`,
		nodeId,
		rendererRole: SEQUENCE_ACTIVATION_ROLE,
		shape: "rectangle",
		fillColor: diagram.style.backgroundColor,
		strokeColor: diagram.style.accentColor,
		x: box.x,
		y: box.y,
		width: box.width,
		height: box.height,
		label: `${participantLabels.get(participantId) ?? participantId} active`,
	};
}

function messageArrowElement(
	{ message, sourceNodeId, targetNodeId, points, selfLabel }: SequenceMessageLayout,
	groupIds: string[],
): ArrowSceneElement {
	return {
		type: "arrow",
		id: `arrow:${message.id}`,
		edgeId: message.id,
		...(selfLabel ? { groupIds } : {}),
		sourceNodeId,
		targetNodeId,
		...(message.type === "return" ? { strokeColor: "#6b7280" } : {}),
		...(message.style === "dashed" || message.type === "return"
			? { strokeStyle: "dashed" as const }
			: {}),
		points,
		label: message.label,
	};
}

function selfLabelElement(
	messageId: string,
	selfLabel: SequenceText,
	groupIds: string[],
): TextSceneElement {
	return {
		type: "text",
		id: `arrow:${messageId}:label`,
		text: selfLabel.text,
		fontSize: selfLabel.fontSize,
		x: selfLabel.x,
		y: selfLabel.y,
		maxWidth: selfLabel.maxWidth,
		groupIds,
	};
}

export interface SequenceRenderOptions {
	/**
	 * Whether a diagram whose labels would read small on a screen tightens its
	 * spacing (spacing); off, it draws at its natural spacing, which a check
	 * compares the tightened drawing with.
	 */
	readonly tighten?: boolean;
}

export function renderSequenceDiagram(
	diagram: SequenceDiagram,
	{ tighten = true }: SequenceRenderOptions = {},
): CanvasSpec {
	const layout = layoutSequenceDiagram(diagram, { tighten });
	const participantLabels = new Map(
		diagram.participants.map((participant) => [participant.id, participant.label]),
	);
	const headers = layout.participants.map(headerElement);
	const headerLabels = layout.participants.map(headerLabelElement);
	const lifelines = layout.participants.map((placed) => lifelineElement(diagram, placed));
	const activationBars = layout.bars.map((bar) => barElement(diagram, participantLabels, bar));
	const messageArrows: ArrowSceneElement[] = [];
	const selfMessageLabels: TextSceneElement[] = [];
	for (const placed of layout.messages) {
		const groupIds = [`message:${placed.message.id}`];
		if (placed.selfLabel) {
			selfMessageLabels.push(selfLabelElement(placed.message.id, placed.selfLabel, groupIds));
		}
		messageArrows.push(messageArrowElement(placed, groupIds));
	}
	const elements = [
		...messageArrows,
		...selfMessageLabels,
		...lifelines,
		...activationBars,
		...headers,
		...headerLabels,
	];
	const zOrder = [
		...lifelines.map((element) => element.id),
		...activationBars.map((element) => element.id),
		...headers.map((element) => element.id),
		...headerLabels.map((element) => element.id),
		...messageArrows.map((element) => element.id),
		...selfMessageLabels.map((element) => element.id),
	];
	return {
		kind: "canvas",
		version: CANVAS_SPEC_VERSION,
		diagramId: diagram.id,
		title: diagram.title,
		width: layout.width,
		height: layout.height,
		accentColor: diagram.style.accentColor,
		backgroundColor: diagram.style.backgroundColor,
		elements,
		layers: [],
		layouts: [],
		zOrder,
	};
}
