import { JOURNEY_MIN_SCORE, type JourneyDiagram, journeySentiment } from "./document";
import {
	CANVAS_SPEC_VERSION,
	SKETCHI_DIAGRAM_PALETTE,
	tint,
	CHART_SERIES_COLORS,
	type CanvasLineElement as LineSceneElement,
	type CanvasShapeElement as NodeSceneElement,
	type CanvasElement as SceneElement,
	type CanvasTextElement as TextSceneElement,
	type CanvasSpec,
} from "@sketchi/drawing";

import {
	DETAIL_FONT,
	LABEL_FONT,
	LINE_HEIGHT,
	NOTE_FONT,
	ROW_FONT,
	SCALE_FONT,
	SCORE_FONT,
	STAGE_FONT,
	SUBTITLE_FONT,
	TITLE_FONT,
} from "./layout/plan-journey";
import {
	layoutJourneyDiagram,
	type JourneyBandLayout,
	type JourneyBox,
	type JourneyColumnLayout,
	type JourneyFace,
	type JourneyLayout,
	type JourneyNoteLayout,
	type JourneyStepLayout,
	type JourneyText,
	type LinePoints,
} from "./layout/place-journey";

const JOURNEY_MARK_ROLE = "journey-mark";

/** A journey mark keeps its role only while it still reads as one: an unlabeled face part on its journey id. */
export function isStructurallyValidJourneyMark(element: {
	readonly id: string;
	readonly nodeId: string;
	readonly icon?: unknown;
}): boolean {
	return (
		element.nodeId.startsWith("journey:face:") &&
		element.id === `node:${element.nodeId}` &&
		element.icon === undefined
	);
}

const INK = SKETCHI_DIAGRAM_PALETTE.ink;
const MUTED_INK = SKETCHI_DIAGRAM_PALETTE.muted;
const DETAIL_COLOR = "#5f574c";
const RULE_COLOR = "#d6cdbd";
const BASELINE_COLOR = "#a89d89";
/** The faint rules at scores 1, 2, 4 and 5; the dashed baseline marks 3. */
const LEVEL_COLOR = "#e9e2d5";
const CURVE_COLOR = SKETCHI_DIAGRAM_PALETTE.muted;
const PAIN_COLOR = "#e34948";
const OPPORTUNITY_COLOR = "#1baf7a";
const PAIN_INK = "#b3261e";
const OPPORTUNITY_INK = "#0b6e4b";
/** Stages cycle through cool hues, so none reads as a pain point, an opportunity or a mood. */
const STAGE_COLORS = [CHART_SERIES_COLORS[0], CHART_SERIES_COLORS[6], CHART_SERIES_COLORS[4]];
/** A face's color by score, red through gray to green; its mouth says the same without color. */
const FACE_COLORS = ["#e34948", "#eb6834", "#a39a8a", "#1baf7a", "#008300"] as const;

interface JourneyScene {
	readonly diagram: JourneyDiagram;
	readonly background: string;
	readonly back: SceneElement[];
	readonly shapes: SceneElement[];
	readonly marks: SceneElement[];
	readonly texts: TextSceneElement[];
}

function faceElements(
	id: string,
	face: JourneyFace,
	score: number,
	background: string,
): { nodes: NodeSceneElement[]; mouth: LineSceneElement } {
	const color = FACE_COLORS[score - JOURNEY_MIN_SCORE]!;
	const groupIds = [`journey:face:${id}`];
	const eye = (side: "left" | "right", box: JourneyBox): NodeSceneElement => ({
		type: "node",
		id: `node:journey:face:${id}:eye-${side}`,
		nodeId: `journey:face:${id}:eye-${side}`,
		kind: "journey-eye",
		rendererRole: JOURNEY_MARK_ROLE,
		shape: "ellipse",
		...box,
		label: `${side} eye`,
		strokeColor: INK,
		strokeWidth: 1,
		fillColor: INK,
		fillStyle: "solid",
		roughness: 0,
		groupIds,
	});
	return {
		nodes: [
			{
				type: "node",
				id: `node:journey:face:${id}`,
				nodeId: `journey:face:${id}`,
				kind: "journey-face",
				rendererRole: JOURNEY_MARK_ROLE,
				shape: "ellipse",
				...face.circle,
				label: `${journeySentiment(score)} (${score})`,
				strokeColor: color,
				strokeWidth: 2,
				fillColor: tint(color, background, 0.4),
				fillStyle: "solid",
				roughness: 0,
				groupIds,
			},
			eye("left", face.leftEye),
			eye("right", face.rightEye),
		],
		mouth: {
			type: "line",
			id: `line:journey:face:${id}:mouth`,
			points: [...face.mouth],
			strokeColor: INK,
			strokeWidth: 2,
			roughness: 0,
			groupIds,
		},
	};
}

function freeText(
	id: string,
	text: JourneyText,
	fontSize: number,
	color: string,
	extra: Partial<TextSceneElement> = {},
): TextSceneElement {
	return {
		type: "text",
		id,
		x: text.x,
		y: text.y,
		text: text.text,
		fontSize,
		lineHeight: LINE_HEIGHT,
		maxWidth: text.maxWidth,
		textColor: color,
		...extra,
	};
}

function boundText(
	id: string,
	containerId: string,
	text: JourneyText,
	fontSize: number,
): TextSceneElement {
	return {
		type: "text",
		id,
		containerId,
		x: text.x,
		y: text.y,
		text: text.text,
		fontSize,
		lineHeight: LINE_HEIGHT,
		maxWidth: text.maxWidth,
		textColor: INK,
	};
}

const ruleElements = (
	id: string,
	stretches: readonly LinePoints[],
	style: Partial<LineSceneElement>,
): LineSceneElement[] =>
	stretches.map((points, index) => ({
		type: "line",
		id: index === 0 ? id : `${id}:${index}`,
		points: [...points],
		...style,
		strokeWidth: 1,
		roughness: 0,
	}));

function paintTitle(scene: JourneyScene, layout: JourneyLayout): void {
	scene.texts.push(
		freeText("text:journey:title", layout.title, TITLE_FONT, INK, { textAlign: "left" }),
		...layout.subtitles.map((line, index) =>
			freeText(`text:journey:subtitle:${index}`, line, SUBTITLE_FONT, MUTED_INK, {
				textAlign: "left",
			}),
		),
	);
}

function paintScale(scene: JourneyScene, band: JourneyBandLayout, bandIndex: number): void {
	const rowLabel = (key: string, label: JourneyText, color: string) =>
		scene.texts.push(
			freeText(`text:journey:row:${bandIndex}:${key}`, label, ROW_FONT, color, {
				textAlign: "left",
			}),
		);
	const { rowLabels } = band;
	rowLabel("steps", rowLabels.steps, MUTED_INK);
	rowLabel("experience", rowLabels.experience, MUTED_INK);
	if (rowLabels.continued)
		scene.texts.push(
			freeText(
				`text:journey:continued:${bandIndex}`,
				rowLabels.continued,
				SCALE_FONT,
				DETAIL_COLOR,
				{
					textAlign: "left",
				},
			),
		);
	for (const { level, label, rule } of band.levels) {
		scene.texts.push(
			freeText(`text:journey:level:${bandIndex}:${level}`, label, SCALE_FONT, DETAIL_COLOR, {
				textAlign: "right",
			}),
		);
		scene.back.push(
			...ruleElements(`line:journey:level:${bandIndex}:${level}`, rule, {
				strokeColor: LEVEL_COLOR,
			}),
		);
	}
	if (rowLabels.pains) rowLabel("pain-points", rowLabels.pains, PAIN_INK);
	if (rowLabels.opportunities) rowLabel("opportunities", rowLabels.opportunities, OPPORTUNITY_INK);
	scene.back.push(
		...ruleElements(`line:journey:baseline:${bandIndex}`, band.baseline, {
			strokeColor: BASELINE_COLOR,
			strokeStyle: "dashed",
		}),
		...band.dividers.flatMap(({ stage, points }) =>
			ruleElements(`line:journey:divider:${stage}`, [points], { strokeColor: RULE_COLOR }),
		),
	);
}

function paintStep(
	scene: JourneyScene,
	step: JourneyStepLayout,
	color: string,
	detailed: boolean,
): void {
	const id = `${step.stage}-${step.index}`;
	const stepId = `journey:step:${id}`;
	const { label: text, score } = scene.diagram.stages[step.stage]!.steps[step.index]!;
	const groupIds = [stepId];
	scene.shapes.push({
		type: "node",
		id: `node:${stepId}`,
		nodeId: stepId,
		kind: "journey-step",
		shape: "rectangle",
		...step.card,
		label: text.trim(),
		strokeColor: color,
		strokeWidth: 1,
		fillColor: tint(color, scene.background, 0.07),
		fillStyle: "solid",
		groupIds,
	});
	scene.texts.push({
		type: "text",
		id: `label:${stepId}`,
		containerId: `node:${stepId}`,
		x: step.label.x,
		y: step.label.y,
		text: step.label.text,
		fontSize: LABEL_FONT,
		lineHeight: LINE_HEIGHT,
		maxWidth: step.label.maxWidth,
		...(detailed ? { verticalAlign: "top" as const } : {}),
		textColor: INK,
		groupIds,
	});
	if (step.details)
		scene.texts.push(
			freeText(`text:${stepId}:details`, step.details, DETAIL_FONT, DETAIL_COLOR, { groupIds }),
		);
	const face = faceElements(id, step.face, score, scene.background);
	scene.marks.push(...face.nodes, face.mouth);
	// The score itself, just above its face and grouped with it, so a 4 reads apart from a 5.
	scene.texts.push(
		freeText(`text:journey:score:${id}`, step.score, SCORE_FONT, INK, {
			groupIds: [`journey:face:${id}`],
		}),
	);
}

function paintNotes(
	scene: JourneyScene,
	column: JourneyColumnLayout,
	kind: "pain" | "opportunity",
	notes: readonly JourneyNoteLayout[],
	stroke: string,
): void {
	const stage = scene.diagram.stages[column.stage]!;
	notes.forEach((note, index) => {
		const noteId = `journey:${kind}:${column.stage}-${index}`;
		scene.shapes.push({
			type: "node",
			id: `node:${noteId}`,
			nodeId: noteId,
			kind: kind === "pain" ? "journey-pain-point" : "journey-opportunity",
			shape: "rectangle",
			...note.box,
			label: (kind === "pain" ? stage.painPoints : stage.opportunities)![index]!.trim(),
			strokeColor: stroke,
			strokeWidth: 1,
			fillColor: tint(stroke, scene.background, 0.1),
			fillStyle: "solid",
		});
		scene.texts.push(boundText(`label:${noteId}`, `node:${noteId}`, note.label, NOTE_FONT));
	});
}

function paintColumn(scene: JourneyScene, column: JourneyColumnLayout, detailed: boolean): void {
	const color = STAGE_COLORS[column.stage % STAGE_COLORS.length]!;
	// A stage that runs on from the band above repeats its header, marked as continued.
	const headerId =
		column.from === 0
			? `journey:stage:${column.stage}`
			: `journey:stage-continued:${column.stage}-${column.from}`;
	scene.shapes.push({
		type: "node",
		id: `node:${headerId}`,
		nodeId: headerId,
		kind: column.from === 0 ? "journey-stage" : "journey-stage-continued",
		shape: "rectangle",
		...column.header,
		label: column.name,
		strokeColor: color,
		strokeWidth: 2,
		fillColor: tint(color, scene.background, 0.22),
		fillStyle: "solid",
	});
	scene.texts.push(
		boundText(`label:${headerId}`, `node:${headerId}`, column.headerLabel, STAGE_FONT),
	);
	for (const step of column.steps) paintStep(scene, step, color, detailed);
	paintNotes(scene, column, "pain", column.pains, PAIN_COLOR);
	paintNotes(scene, column, "opportunity", column.opportunities, OPPORTUNITY_COLOR);
}

function paintCurve(scene: JourneyScene, band: JourneyBandLayout, bandIndex: number): void {
	const { curve } = band;
	const line = (id: string, points: LineSceneElement["points"], dashed: boolean) =>
		scene.back.push({
			type: "line",
			id,
			points,
			strokeColor: CURVE_COLOR,
			...(dashed ? { strokeStyle: "dashed" as const } : {}),
			strokeWidth: 2,
			roughness: 0,
		});
	if (curve.length >= 2)
		line(`line:journey:curve:${bandIndex}`, [curve[0]!, curve[1]!, ...curve.slice(2)], false);
	if (band.curveIn) line(`line:journey:curve-in:${bandIndex}`, [...band.curveIn], true);
	if (band.curveOut) line(`line:journey:curve-out:${bandIndex}`, [...band.curveOut], true);
}

/**
 * Render a user journey map: stages as colored headers across the top, each
 * step's card under its stage in reading order, an experience curve through a
 * face per step at its score (5 at the top, 1 at the bottom) over a dashed
 * neutral baseline, and each stage's pain points and opportunities in rows
 * beneath it. A journey too wide to read at JOURNEY_MAX_ASPECT narrows its
 * cards, then wraps into bands of whole stages, one under another.
 */
export function renderJourneyDiagram(diagram: JourneyDiagram): CanvasSpec {
	const layout = layoutJourneyDiagram(diagram);
	const background = diagram.style.backgroundColor;
	const scene: JourneyScene = { diagram, background, back: [], shapes: [], marks: [], texts: [] };
	paintTitle(scene, layout);
	layout.bands.forEach((band, bandIndex) => {
		paintScale(scene, band, bandIndex);
		for (const column of band.columns) paintColumn(scene, column, layout.detailed);
		paintCurve(scene, band, bandIndex);
	});
	// Rules and the curve sit behind the cards and faces that stand on them.
	const elements: SceneElement[] = [...scene.back, ...scene.shapes, ...scene.marks, ...scene.texts];
	return {
		kind: "canvas",
		version: CANVAS_SPEC_VERSION,
		diagramId: diagram.id,
		title: diagram.title,
		width: layout.width,
		height: layout.height,
		accentColor: diagram.style.accentColor,
		backgroundColor: background,
		elements,
		layers: [],
		layouts: [],
		zOrder: elements.map((element) => element.id),
	};
}
