import {
	canvasNodeIconBand,
	estimateTextWidth,
	wrapTextToWidth,
	wrappedLabelWidth,
} from "@sketchi/drawing";
import { type SequenceDiagram, sequenceActivationId, sequenceLifelineId } from "./document";

/**
 * A participant's active period: from a call it receives to its return to the
 * caller. Spans are derived from message order, never authored, and stack when
 * the participant is called again before it returns: `depth` is the lowest
 * lane no overlapping span on the same lifeline uses, so overlapping spans
 * never share a depth and nested spans keep their nesting order.
 */
export interface SequenceActivation {
	readonly participantId: string;
	readonly callMessageId: string;
	readonly returnMessageId: string;
	/** Index of the call in `messages`. */
	readonly startIndex: number;
	/** Index of the matching return in `messages`. */
	readonly endIndex: number;
	readonly depth: number;
}

/**
 * Pair each return with the latest unanswered call from its target to its
 * source. Calls nobody answers (fire-and-forget) and returns without an open
 * call open no span; answering one call leaves every other open call open.
 * Self-messages take no part: they neither open a call nor answer one.
 */
export function sequenceActivations(diagram: SequenceDiagram): SequenceActivation[] {
	const open = new Map<string, { caller: string; index: number; messageId: string }[]>();
	const spans: Omit<SequenceActivation, "depth">[] = [];
	diagram.messages.forEach((message, index) => {
		if (message.source === message.target) return;
		if (message.type !== "return") {
			open.set(message.target, [
				...(open.get(message.target) ?? []),
				{ caller: message.source, index, messageId: message.id },
			]);
			return;
		}
		const calls = open.get(message.source) ?? [];
		const matched = calls.findLastIndex((call) => call.caller === message.target);
		const call = calls[matched];
		if (!call) return;
		// Other calls stay open, even when they interleave with this one.
		open.set(
			message.source,
			calls.filter((_, callIndex) => callIndex !== matched),
		);
		spans.push({
			participantId: message.source,
			callMessageId: call.messageId,
			returnMessageId: message.id,
			startIndex: call.index,
			endIndex: index,
		});
	});
	// Interval lane assignment. In start order, each span takes the lowest depth
	// that no still-open span on its lifeline holds and that sits above every
	// span enclosing it, so overlapping spans never share a depth and nested
	// spans always draw inside their enclosing span.
	const laid: SequenceActivation[] = [];
	for (const span of spans.toSorted((left, right) => left.startIndex - right.startIndex)) {
		const open = laid.filter(
			(other) => other.participantId === span.participantId && other.endIndex > span.startIndex,
		);
		const taken = new Set(open.map((other) => other.depth));
		let depth = Math.max(
			0,
			...open.filter((other) => other.endIndex > span.endIndex).map((other) => other.depth + 1),
		);
		while (taken.has(depth)) depth += 1;
		laid.push({ ...span, depth });
	}
	return laid;
}

const PADDING = 48;
const HEADER_WIDTH = 180;
const HEADER_HEIGHT = 72;
const HEADER_LABEL_PADDING = 24;
const HEADER_LABEL_WIDTH = HEADER_WIDTH - HEADER_LABEL_PADDING;
const PARTICIPANT_GAP = 140;
const MESSAGE_GAP = 88;
export const MESSAGE_TOP_GAP = 64;
export const LIFELINE_BOTTOM_GAP = 56;
export const LIFELINE_WIDTH = 2;
const LABEL_FONT_SIZE = 14;
const LABEL_LINE_HEIGHT = 1.35;
const LABEL_VERTICAL_PADDING = 18;
/** Participant logos match the size flowchart rectangles draw. */
const HEADER_ICON_SIZE = 28;
export const ACTIVATION_WIDTH = 12;
/** Each nested activation shifts right by half a bar, as in UML. */
export const ACTIVATION_NEST_OFFSET = ACTIVATION_WIDTH / 2;
/** Bars reach past their call and return rows so both arrows land inside them. */
const ACTIVATION_OVERHANG = 12;
/** Self-message labels wrap like connector labels. */
const SELF_LABEL_FONT_SIZE = 13;
const SELF_LABEL_MAX_WIDTH = 160;
/** A self-message's loop reaches this far right of its bar or lifeline. */
const SELF_LOOP_WIDTH = 32;
const SELF_LOOP_MIN_HEIGHT = 32;
/** A self-message's label sits this far right of its loop. */
const SELF_LABEL_GAP = 10;
/** A self-message's label keeps this far from the next participant's bars. */
const SELF_LABEL_CLEARANCE = 24;
/**
 * A message label centered closer than this to a lifeline it passes would sit
 * on it: connector labels wrap at 160px, a little wider for a whole long word.
 */
const PASSED_LIFELINE_CLEARANCE = 100;
/** Message labels, as the Excalidraw adapter draws them: 13 px, wrapped at 160. */
const MESSAGE_LABEL_FONT_SIZE = 13;
const MESSAGE_LABEL_MAX_WIDTH = 160;
/**
 * A diagram fitted to a 2000 px screen whose message labels would read smaller
 * than this tightens its gaps toward the least that keeps every label, bar and
 * header apart, until they read this large or the gaps can tighten no more.
 */
const FITTED_LONG_SIDE = 2000;
const EXPORT_PADDING = 20;
const READABLE_FITTED_LABEL = 10;
/** How near a label may come to anything else and still read apart from it. */
const LABEL_TOUCH = 4;
/** Room a tightened row keeps between the labels of neighboring messages. */
const ROW_LABEL_CLEARANCE = 12;
/** The least gap between rows: the bars a row closes and the next opens stand apart. */
const MIN_MESSAGE_GAP = 4 * ACTIVATION_OVERHANG;
/** Room a tightened column keeps between headers, and beside a label in its gap. */
const MIN_HEADER_GAP = 40;
const COLUMN_LABEL_CLEARANCE = 24;

type SequenceParticipant = SequenceDiagram["participants"][number];
type SequenceMessage = SequenceDiagram["messages"][number];

interface SequencePoint {
	readonly x: number;
	readonly y: number;
}

interface SequenceBox {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

export interface SequenceText {
	readonly text: string;
	readonly x: number;
	readonly y: number;
	readonly fontSize: number;
	readonly maxWidth: number;
}

interface SequenceHeaderLabel extends SequenceText {
	readonly verticalAlign: "bottom" | undefined;
}

export interface SequenceParticipantLayout {
	readonly participant: SequenceParticipant;
	readonly header: SequenceBox;
	readonly headerIcon: { readonly slug: string; readonly size: number } | undefined;
	readonly headerLabel: SequenceHeaderLabel;
	readonly lifeline: SequenceBox;
}

export interface SequenceBarLayout {
	readonly participantId: string;
	readonly nodeId: string;
	readonly box: SequenceBox;
}

export interface SequenceMessageLayout {
	readonly message: SequenceMessage;
	readonly sourceNodeId: string;
	readonly targetNodeId: string;
	readonly points: [SequencePoint, ...SequencePoint[]];
	readonly selfLabel: SequenceText | undefined;
}

interface SequenceLayout {
	readonly participants: readonly SequenceParticipantLayout[];
	readonly bars: readonly SequenceBarLayout[];
	readonly messages: readonly SequenceMessageLayout[];
	readonly width: number;
	readonly height: number;
}

interface LabelSize {
	readonly width: number;
	readonly height: number;
}

interface SequenceSizing {
	readonly diagram: SequenceDiagram;
	readonly headerLabels: ReadonlyMap<string, string>;
	readonly headerWidth: number;
	readonly headerHeight: number;
	readonly naturalStep: number;
	readonly lifelineY: number;
	readonly labelHeights: readonly number[];
	readonly firstMessageY: number;
	readonly selfLabels: ReadonlyMap<string, LabelSize>;
	readonly spans: readonly SequenceActivation[];
	readonly selfReach: readonly number[];
}

interface SpanBar {
	readonly activation: SequenceActivation;
	readonly bar: SequenceBarLayout;
}

interface SequencePlacement {
	readonly sizing: SequenceSizing;
	readonly rowYs: readonly number[];
	readonly centerX: ReadonlyMap<string, number>;
	readonly centers: readonly number[];
	readonly spanBars: readonly SpanBar[];
	readonly selfBars: ReadonlyMap<string, SequenceBarLayout>;
}

/** A message's label, wrapped as the adapter wraps it and centered on its line; a loop's is beside it. */
function messageLabelSize(message: {
	readonly source: string;
	readonly target: string;
	readonly label: string;
}): LabelSize {
	if (message.source === message.target) return { width: 0, height: 0 };
	const text = wrapTextToWidth(message.label, MESSAGE_LABEL_MAX_WIDTH, MESSAGE_LABEL_FONT_SIZE);
	return {
		width: wrappedLabelWidth(text, MESSAGE_LABEL_FONT_SIZE, MESSAGE_LABEL_MAX_WIDTH),
		height: text.split("\n").length * MESSAGE_LABEL_FONT_SIZE * LABEL_LINE_HEIGHT,
	};
}

/** Half of each of two stacked labels plus the clearance between them. */
function labelRoom(above: number, below: number): number {
	return Math.ceil((above + below) / 2 + ROW_LABEL_CLEARANCE);
}

function selfLabelSize(label: string): LabelSize {
	const text = wrapTextToWidth(label, SELF_LABEL_MAX_WIDTH, SELF_LABEL_FONT_SIZE);
	return {
		width: wrappedLabelWidth(text, SELF_LABEL_FONT_SIZE, SELF_LABEL_MAX_WIDTH),
		height: Math.ceil(text.split("\n").length * SELF_LABEL_FONT_SIZE * LABEL_LINE_HEIGHT),
	};
}

function wrappedHeaderLabels(diagram: SequenceDiagram): Map<string, string> {
	return new Map(
		diagram.participants.map((participant) => [
			participant.id,
			wrapTextToWidth(participant.label, HEADER_LABEL_WIDTH, LABEL_FONT_SIZE),
		]),
	);
}

/**
 * Whole words may wrap wider than a header; every header widens to the
 * widest label so columns stay even, and the lifelines re-space with them.
 */
function headerColumnWidth(headerLabels: ReadonlyMap<string, string>): number {
	return Math.max(
		HEADER_WIDTH,
		...[...headerLabels.values()].map(
			(label) => Math.ceil(estimateTextWidth(label, LABEL_FONT_SIZE)) + HEADER_LABEL_PADDING,
		),
	);
}

function headerIcon(
	participant: SequenceParticipant,
): { readonly slug: string; readonly size: number } | undefined {
	return participant.icon ? { slug: participant.icon.slug, size: HEADER_ICON_SIZE } : undefined;
}

function headerRowHeight(
	diagram: SequenceDiagram,
	headerLabels: ReadonlyMap<string, string>,
): number {
	return diagram.participants.reduce(
		(height, participant) =>
			Math.max(
				height,
				Math.ceil(
					(headerLabels.get(participant.id) ?? participant.label).split("\n").length *
						LABEL_FONT_SIZE *
						LABEL_LINE_HEIGHT,
				) +
					LABEL_VERTICAL_PADDING +
					canvasNodeIconBand(headerIcon(participant)),
			),
		HEADER_HEIGHT,
	);
}

function loopHeight(sizing: Pick<SequenceSizing, "selfLabels">, messageId: string): number {
	const size = sizing.selfLabels.get(messageId);
	return size ? Math.max(SELF_LOOP_MIN_HEIGHT, size.height) : 0;
}

/** Depth of the innermost bar active on a participant's row, or -1 for none. */
function activeDepth(
	spans: readonly SequenceActivation[],
	participantId: string,
	index: number,
): number {
	return Math.max(
		-1,
		...spans
			.filter(
				(span) =>
					span.participantId === participantId &&
					span.startIndex <= index &&
					index <= span.endIndex,
			)
			.map((span) => span.depth),
	);
}

/** How far right of its lifeline a bar at this depth ends. */
function barRight(depth: number): number {
	return depth < 0 ? LIFELINE_WIDTH / 2 : depth * ACTIVATION_NEST_OFFSET + ACTIVATION_WIDTH / 2;
}

/**
 * Bars nest rightward, so a self-message deep inside them reaches further
 * right: the gap after its participant widens until its label clears the
 * next participant's bars. Diagrams without one keep even columns.
 */
function selfReach(
	diagram: SequenceDiagram,
	selfLabels: ReadonlyMap<string, LabelSize>,
	spans: readonly SequenceActivation[],
): number[] {
	return diagram.participants.map((participant) =>
		Math.max(
			0,
			...diagram.messages.flatMap((message, index) => {
				const label = selfLabels.get(message.id);
				if (!label || message.source !== participant.id) return [];
				const depth = activeDepth(spans, participant.id, index);
				const loopStart = barRight(message.type === "return" ? depth : depth + 1);
				return [
					loopStart +
						SELF_LOOP_WIDTH +
						SELF_LABEL_GAP +
						label.width +
						ACTIVATION_WIDTH / 2 +
						SELF_LABEL_CLEARANCE,
				];
			}),
		),
	);
}

function sizeSequence(diagram: SequenceDiagram): SequenceSizing {
	const headerLabels = wrappedHeaderLabels(diagram);
	const headerWidth = headerColumnWidth(headerLabels);
	const headerHeight = headerRowHeight(diagram, headerLabels);
	const lifelineY = PADDING + headerHeight;
	// A label taller than its row's room pushes the rows apart instead of drawing over them.
	const labelHeights = diagram.messages.map((message) => messageLabelSize(message).height);
	const selfLabels = new Map(
		diagram.messages.flatMap((message) =>
			message.source === message.target ? [[message.id, selfLabelSize(message.label)]] : [],
		),
	);
	const spans = sequenceActivations(diagram);
	return {
		diagram,
		headerLabels,
		headerWidth,
		headerHeight,
		naturalStep: headerWidth + PARTICIPANT_GAP,
		lifelineY,
		labelHeights,
		firstMessageY: lifelineY + Math.max(MESSAGE_TOP_GAP, labelRoom(labelHeights[0] ?? 0, 0)),
		selfLabels,
		spans,
		selfReach: selfReach(diagram, selfLabels, spans),
	};
}

function rowTops(sizing: SequenceSizing, messageGap: number): number[] {
	const { labelHeights } = sizing;
	const rowYs: number[] = [];
	let nextRowY = sizing.firstMessageY;
	sizing.diagram.messages.forEach((message, index) => {
		rowYs.push(nextRowY);
		nextRowY +=
			Math.max(messageGap, labelRoom(labelHeights[index] ?? 0, labelHeights[index + 1] ?? 0)) +
			loopHeight(sizing, message.id);
	});
	return rowYs;
}

function lifelineLength(sizing: SequenceSizing, rowYs: readonly number[]): number {
	const lastMessage = sizing.diagram.messages.at(-1);
	const lastRowBottom = lastMessage
		? (rowYs.at(-1) ?? sizing.firstMessageY) + loopHeight(sizing, lastMessage.id)
		: sizing.firstMessageY;
	return (
		lastRowBottom -
		sizing.lifelineY +
		Math.max(LIFELINE_BOTTOM_GAP, labelRoom(sizing.labelHeights.at(-1) ?? 0, 0))
	);
}

function columnCenters(sizing: SequenceSizing, columnStep: number): number[] {
	const columnGaps = sizing.selfReach.map((reach) => Math.max(columnStep, reach));
	let nextCenterX = PADDING + sizing.headerWidth / 2;
	return sizing.diagram.participants.map((_, index) => {
		const centerX = nextCenterX;
		nextCenterX += columnGaps[index] ?? columnStep;
		return centerX;
	});
}

function placeParticipants(
	sizing: SequenceSizing,
	centers: readonly number[],
	lifelineHeight: number,
): SequenceParticipantLayout[] {
	const { headerWidth, headerHeight } = sizing;
	return sizing.diagram.participants.map((participant, index) => {
		const centerX = centers[index] ?? 0;
		return {
			participant,
			header: {
				x: centerX - headerWidth / 2,
				y: PADDING,
				width: headerWidth,
				height: headerHeight,
			},
			headerIcon: headerIcon(participant),
			headerLabel: {
				text: sizing.headerLabels.get(participant.id) ?? participant.label,
				x: centerX,
				y: PADDING + headerHeight / 2,
				fontSize: LABEL_FONT_SIZE,
				maxWidth: headerWidth - HEADER_LABEL_PADDING,
				// The logo sits at the top of the header; the label stacks beneath it.
				verticalAlign: participant.icon ? "bottom" : undefined,
			},
			lifeline: {
				x: centerX - LIFELINE_WIDTH / 2,
				y: sizing.lifelineY,
				width: LIFELINE_WIDTH,
				height: lifelineHeight,
			},
		};
	});
}

function rowY(placement: SequencePlacement, index: number): number {
	return placement.rowYs[index] ?? placement.sizing.firstMessageY;
}

function placeBar(
	centerX: ReadonlyMap<string, number>,
	participantId: string,
	messageId: string,
	depth: number,
	top: number,
	bottom: number,
): SequenceBarLayout {
	return {
		participantId,
		nodeId: sequenceActivationId(participantId, messageId),
		box: {
			x: (centerX.get(participantId) ?? 0) - ACTIVATION_WIDTH / 2 + depth * ACTIVATION_NEST_OFFSET,
			y: top,
			width: ACTIVATION_WIDTH,
			height: bottom - top,
		},
	};
}

/**
 * A self-call returns into a short bar one step inside its innermost active
 * bar, as UML nests a participant's call to itself.
 */
function placeSelfBars(
	sizing: SequenceSizing,
	centerX: ReadonlyMap<string, number>,
	rowYs: readonly number[],
): Map<string, SequenceBarLayout> {
	return new Map(
		sizing.diagram.messages.flatMap((message, index) => {
			if (message.source !== message.target || message.type === "return") return [];
			const depth = activeDepth(sizing.spans, message.source, index) + 1;
			const returnY = (rowYs[index] ?? sizing.firstMessageY) + loopHeight(sizing, message.id);
			return [
				[
					message.id,
					placeBar(
						centerX,
						message.source,
						message.id,
						depth,
						returnY - ACTIVATION_OVERHANG,
						returnY + ACTIVATION_OVERHANG,
					),
				] as const,
			];
		}),
	);
}

/**
 * Where a message meets a participant: the bar of the span it opens or
 * closes, otherwise the innermost bar active on its row (overlapping bars
 * never share a depth), otherwise the lifeline.
 */
function attachment(
	placement: SequencePlacement,
	participantId: string,
	index: number,
	messageId: string,
	towardX: number,
): { readonly nodeId: string; readonly x: number } {
	const centerX = placement.centerX.get(participantId) ?? 0;
	const rightward = towardX > centerX;
	const active = placement.spanBars.filter(
		({ activation }) =>
			activation.participantId === participantId &&
			activation.startIndex <= index &&
			index <= activation.endIndex,
	);
	const spanBar =
		active.find(
			({ activation }) =>
				activation.callMessageId === messageId || activation.returnMessageId === messageId,
		) ??
		active.reduce<SpanBar | undefined>(
			(innermost, candidate) =>
				!innermost || candidate.activation.depth > innermost.activation.depth
					? candidate
					: innermost,
			undefined,
		);
	if (!spanBar) {
		return {
			nodeId: sequenceLifelineId(participantId),
			x: centerX + ((rightward ? 1 : -1) * LIFELINE_WIDTH) / 2,
		};
	}
	const { box } = spanBar.bar;
	return { nodeId: spanBar.bar.nodeId, x: rightward ? box.x + box.width : box.x };
}

/**
 * Excalidraw centers a bound label on a three-point arrow's middle point, and
 * on a two-point arrow's midpoint. When that midpoint sits on a lifeline the
 * message passes (with even columns, when it spans an even number of them),
 * a middle point moves its label to the gap on the source side of that
 * lifeline.
 */
function labelPoint(
	centers: readonly number[],
	sourceCenter: number,
	targetCenter: number,
	y: number,
): SequencePoint[] {
	const midpoint = (sourceCenter + targetCenter) / 2;
	const direction = Math.sign(targetCenter - sourceCenter);
	const passed = centers.findIndex(
		(center) =>
			Math.abs(center - midpoint) < PASSED_LIFELINE_CLEARANCE &&
			Math.min(sourceCenter, targetCenter) < center &&
			center < Math.max(sourceCenter, targetCenter),
	);
	const lifeline = centers[passed];
	const sourceSide = centers[passed - direction];
	if (lifeline === undefined || sourceSide === undefined) return [];
	return [{ x: (lifeline + sourceSide) / 2, y }];
}

function placeMessage(
	placement: SequencePlacement,
	message: SequenceMessage,
	index: number,
): SequenceMessageLayout {
	// Validation guarantees both participants exist.
	const sourceCenter = placement.centerX.get(message.source) ?? 0;
	const targetCenter = placement.centerX.get(message.target) ?? 0;
	const source = attachment(placement, message.source, index, message.id, targetCenter);
	const target = attachment(placement, message.target, index, message.id, sourceCenter);
	const y = rowY(placement, index);
	return {
		message,
		sourceNodeId: source.nodeId,
		targetNodeId: target.nodeId,
		points: [
			{ x: source.x, y },
			...labelPoint(placement.centers, sourceCenter, targetCenter, y),
			{ x: target.x, y },
		],
		selfLabel: undefined,
	};
}

/**
 * A self-message leaves the right edge of its participant's innermost bar
 * (or lifeline), runs out, down its row's loop height and back into its own
 * bar. Excalidraw centers a bound label on its arrow's line, so the label is
 * a free text beside the loop's outer leg, grouped with the loop, as
 * flowcharts place their branch labels.
 */
function placeSelfMessage(
	placement: SequencePlacement,
	message: SequenceMessage,
	index: number,
): SequenceMessageLayout {
	const { sizing } = placement;
	const source = attachment(placement, message.source, index, message.id, Number.POSITIVE_INFINITY);
	const bar = placement.selfBars.get(message.id);
	const target = bar ? { nodeId: bar.nodeId, x: bar.box.x + bar.box.width } : source;
	const outerX = Math.max(source.x, target.x) + SELF_LOOP_WIDTH;
	const top = rowY(placement, index);
	const bottom = top + loopHeight(sizing, message.id);
	return {
		message,
		sourceNodeId: source.nodeId,
		targetNodeId: target.nodeId,
		points: [
			{ x: source.x, y: top },
			{ x: outerX, y: top },
			{ x: outerX, y: bottom },
			{ x: target.x, y: bottom },
		],
		selfLabel: {
			text: message.label,
			x: outerX + SELF_LABEL_GAP + (sizing.selfLabels.get(message.id)?.width ?? 0) / 2,
			y: (top + bottom) / 2,
			fontSize: SELF_LABEL_FONT_SIZE,
			maxWidth: SELF_LABEL_MAX_WIDTH,
		},
	};
}

/** The scene holds every self-message label beside its loop. */
function canvasWidth(
	sizing: SequenceSizing,
	centers: readonly number[],
	messages: readonly SequenceMessageLayout[],
): number {
	const labelsRight = Math.max(
		0,
		...messages.flatMap(({ message, points }) => {
			const label = sizing.selfLabels.get(message.id);
			return label && points[1] ? [points[1].x + SELF_LABEL_GAP + label.width] : [];
		}),
	);
	return Math.max(
		(centers.at(-1) ?? PADDING) + sizing.headerWidth / 2 + PADDING,
		Math.ceil(labelsRight) + PADDING,
	);
}

function placeSequence(
	sizing: SequenceSizing,
	messageGap: number,
	columnStep: number,
): SequenceLayout {
	const { diagram } = sizing;
	const rowYs = rowTops(sizing, messageGap);
	const lifelineHeight = lifelineLength(sizing, rowYs);
	const columns = columnCenters(sizing, columnStep);
	const centerX = new Map(
		diagram.participants.map((participant, index) => [participant.id, columns[index] ?? 0]),
	);
	const spanBars = sizing.spans.map((activation): SpanBar => ({
		activation,
		bar: placeBar(
			centerX,
			activation.participantId,
			activation.callMessageId,
			activation.depth,
			(rowYs[activation.startIndex] ?? sizing.firstMessageY) - ACTIVATION_OVERHANG,
			(rowYs[activation.endIndex] ?? sizing.firstMessageY) + ACTIVATION_OVERHANG,
		),
	}));
	const placement: SequencePlacement = {
		sizing,
		rowYs,
		centerX,
		centers: diagram.participants.map((participant) => centerX.get(participant.id) ?? 0),
		spanBars,
		selfBars: placeSelfBars(sizing, centerX, rowYs),
	};
	const messages = diagram.messages.map((message, index) =>
		message.source === message.target
			? placeSelfMessage(placement, message, index)
			: placeMessage(placement, message, index),
	);
	return {
		participants: placeParticipants(sizing, columns, lifelineHeight),
		bars: [...spanBars.map(({ bar }) => bar), ...placement.selfBars.values()],
		messages,
		width: canvasWidth(sizing, placement.centers, messages),
		height: sizing.lifelineY + lifelineHeight + PADDING,
	};
}

/**
 * The gap between message rows and the step between lifelines. A diagram whose
 * message labels, fitted to a 2000 px screen, would read smaller than
 * READABLE_FITTED_LABEL tightens them, each only as far as its long side
 * takes: rows to the least gap that keeps neighboring labels and bars apart,
 * lifelines to the least step that holds the widest label between two bars
 * and keeps headers apart. Otherwise both keep their natural size.
 */
function spacing(sizing: SequenceSizing): {
	readonly messageGap: number;
	readonly columnStep: number;
} {
	const { diagram, headerWidth, firstMessageY, selfReach, naturalStep } = sizing;
	const rows = diagram.messages.length;
	const loops = diagram.messages.reduce((sum, message) => sum + loopHeight(sizing, message.id), 0);
	const height = (gap: number) =>
		firstMessageY + Math.max(0, rows - 1) * gap + loops + LIFELINE_BOTTOM_GAP + PADDING;
	const width = (step: number) =>
		2 * PADDING +
		headerWidth +
		selfReach.slice(0, -1).reduce((sum, reach) => sum + Math.max(step, reach), 0);
	const natural = { messageGap: MESSAGE_GAP, columnStep: naturalStep };
	const fitted = (long: number) =>
		(MESSAGE_LABEL_FONT_SIZE * FITTED_LONG_SIDE) / (long + 2 * EXPORT_PADDING);
	if (fitted(Math.max(height(MESSAGE_GAP), width(naturalStep))) >= READABLE_FITTED_LABEL)
		return natural;
	const labels = diagram.messages.map(messageLabelSize);
	const leastGap = Math.ceil(
		Math.max(
			MIN_MESSAGE_GAP,
			...labels
				.slice(1)
				.map((label, index) => (labels[index]!.height + label.height) / 2 + ROW_LABEL_CLEARANCE),
		),
	);
	const leastStep = Math.ceil(
		Math.max(
			headerWidth + MIN_HEADER_GAP,
			...labels.map((label) => label.width + 2 * (ACTIVATION_WIDTH + COLUMN_LABEL_CLEARANCE)),
		),
	);
	const [gapFloor, stepFloor] = [Math.min(leastGap, MESSAGE_GAP), Math.min(leastStep, naturalStep)];
	// The long side both can reach, or the one that reads READABLE_FITTED_LABEL if longer.
	const long = Math.max(
		(MESSAGE_LABEL_FONT_SIZE * FITTED_LONG_SIDE) / READABLE_FITTED_LABEL - 2 * EXPORT_PADDING,
		height(gapFloor),
		width(stepFloor),
	);
	let step = naturalStep;
	if (width(step) > long) {
		let [low, high] = [stepFloor, naturalStep];
		for (let round = 0; round < 24; round += 1) {
			const middle = (low + high) / 2;
			if (width(middle) <= long) low = middle;
			else high = middle;
		}
		step = Math.floor(low);
	}
	const gap =
		rows > 1 && height(MESSAGE_GAP) > long
			? Math.max(gapFloor, Math.floor((long - height(0)) / (rows - 1)))
			: MESSAGE_GAP;
	return { messageGap: gap, columnStep: step };
}

/**
 * The diagram placed at the target spacing, or, where its labels there touch
 * more bars, lifelines or other labels than at the natural spacing, eased back
 * toward it: lifelines first, by the least step at which they touch no more,
 * then rows. A bar nested deep inside another moves a message's end, and so
 * its label, far past its lifeline, which no fixed floor foresees.
 */
function tightened(
	sizing: SequenceSizing,
	natural: SequenceLayout,
	target: { readonly messageGap: number; readonly columnStep: number },
): SequenceLayout {
	const { naturalStep } = sizing;
	const allowed = labelClashes(natural);
	const clear = (gap: number, step: number) =>
		labelClashes(placeSequence(sizing, gap, step)) <= allowed;
	/** The least value from `from` up to `to`, which is clear, at which `clearAt` holds. */
	const least = (from: number, to: number, clearAt: (value: number) => boolean) => {
		let [low, high] = [from, to];
		while (high - low > 1) {
			const middle = Math.floor((low + high) / 2);
			if (clearAt(middle)) high = middle;
			else low = middle;
		}
		return high;
	};
	let { messageGap: gap, columnStep: step } = target;
	if (!clear(gap, step)) {
		if (clear(gap, naturalStep)) step = least(step, naturalStep, (value) => clear(gap, value));
		else {
			step = naturalStep;
			gap = least(gap, MESSAGE_GAP, (value) => clear(value, step));
		}
	}
	return placeSequence(sizing, gap, step);
}

interface LabelBox {
	readonly left: number;
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
}

/** The box a message label paints in: a self-message's free label where it stands, any other bound to its arrow. */
function messageLabelBoxes(layout: SequenceLayout): LabelBox[] {
	return layout.messages.flatMap(({ message, points, selfLabel }) => {
		if (!message.label) return [];
		const middle = Math.floor(points.length / 2);
		// Excalidraw centers a bound label on an odd arrow's middle point, else its middle segment's.
		const center = selfLabel
			? selfLabel
			: points.length % 2 === 1
				? points[middle]!
				: {
						x: (points[middle - 1]!.x + points[middle]!.x) / 2,
						y: (points[middle - 1]!.y + points[middle]!.y) / 2,
					};
		const [fontSize, maxWidth] = selfLabel
			? [SELF_LABEL_FONT_SIZE, SELF_LABEL_MAX_WIDTH]
			: [MESSAGE_LABEL_FONT_SIZE, MESSAGE_LABEL_MAX_WIDTH];
		const text = wrapTextToWidth(selfLabel?.text ?? message.label, maxWidth, fontSize);
		const [width, height] = [
			wrappedLabelWidth(text, fontSize, maxWidth),
			Math.ceil(text.split("\n").length * fontSize * LABEL_LINE_HEIGHT),
		];
		return [
			{
				left: center.x - width / 2,
				top: center.y - height / 2,
				right: center.x + width / 2,
				bottom: center.y + height / 2,
			},
		];
	});
}

function boxEdges(box: SequenceBox): LabelBox {
	return { left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height };
}

/** Labels that touch a header, lifeline or bar, and pairs of labels that touch, within a hair. */
function labelClashes(layout: SequenceLayout): number {
	const labels = messageLabelBoxes(layout);
	const nodes = [
		...layout.participants.map(({ lifeline }) => boxEdges(lifeline)),
		...layout.bars.map(({ box }) => boxEdges(box)),
		...layout.participants.map(({ header }) => boxEdges(header)),
	];
	const touch = (a: LabelBox, b: LabelBox) =>
		a.left < b.right + LABEL_TOUCH &&
		b.left < a.right + LABEL_TOUCH &&
		a.top < b.bottom + LABEL_TOUCH &&
		b.top < a.bottom + LABEL_TOUCH;
	let clashes = 0;
	for (const [index, label] of labels.entries()) {
		clashes += nodes.filter((node) => touch(label, node)).length;
		clashes += labels.slice(index + 1).filter((other) => touch(label, other)).length;
	}
	return clashes;
}

/**
 * Lay out a canonical sequence diagram: participants become ordered header
 * columns with lifelines, messages become rows in chronological order, and
 * each answered call places an activation bar on the called lifeline. Messages
 * attach to the innermost bar active on their row, otherwise to the lifeline.
 * A self-message loops out of its lifeline and back on its own, taller row,
 * and a self-call returns into a short bar nested inside the active one.
 */
export function layoutSequenceDiagram(
	diagram: SequenceDiagram,
	{ tighten }: { readonly tighten: boolean },
): SequenceLayout {
	const sizing = sizeSequence(diagram);
	const natural = placeSequence(sizing, MESSAGE_GAP, sizing.naturalStep);
	if (!tighten) return natural;
	const target = spacing(sizing);
	if (target.messageGap === MESSAGE_GAP && target.columnStep === sizing.naturalStep) return natural;
	return tightened(sizing, natural, target);
}
