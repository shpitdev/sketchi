import {
	JOURNEY_MAX_SCORE,
	JOURNEY_MIN_SCORE,
	JOURNEY_NEUTRAL_SCORE,
	type JourneyDiagram,
} from "../document";
import { ruleStretchesClearOfText, type RuleBox } from "../../lines-under-text";

import {
	BAND_GAP,
	BOUND_INSET,
	BOX_PAD_X,
	CARD_PAD_BOTTOM,
	chooseJourneyPlan,
	clearMeasuredText,
	EXPERIENCE_TOP_PAD,
	experienceHeight,
	FACE_SIZE,
	measure,
	NOTE_GAP,
	PADDING,
	round,
	ROW_GAP,
	ROW_LABEL_GAP,
	SCORE_FONT,
	SCORE_GAP,
	STAGE_GAP,
	stageName,
	type Measured,
	type StageColumn,
	type BandPlan,
	type Plan,
} from "./plan-journey";

interface Point {
	readonly x: number;
	readonly y: number;
}

export type LinePoints = readonly [Point, Point];

export interface JourneyBox {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

export interface JourneyText {
	readonly text: string;
	readonly x: number;
	readonly y: number;
	readonly maxWidth: number;
}

export interface JourneyFace {
	readonly center: Point;
	readonly circle: JourneyBox;
	readonly leftEye: JourneyBox;
	readonly rightEye: JourneyBox;
	readonly mouth: readonly [Point, Point, ...Point[]];
}

export interface JourneyStepLayout {
	readonly stage: number;
	readonly index: number;
	readonly card: JourneyBox;
	readonly label: JourneyText;
	readonly details: JourneyText | undefined;
	readonly face: JourneyFace;
	readonly score: JourneyText;
}

export interface JourneyNoteLayout {
	readonly box: JourneyBox;
	readonly label: JourneyText;
}

export interface JourneyColumnLayout {
	readonly stage: number;
	readonly from: number;
	readonly name: string;
	readonly header: JourneyBox;
	readonly headerLabel: JourneyText;
	readonly steps: readonly JourneyStepLayout[];
	readonly pains: readonly JourneyNoteLayout[];
	readonly opportunities: readonly JourneyNoteLayout[];
}

interface JourneyLevelLayout {
	readonly level: number;
	readonly label: JourneyText;
	readonly rule: readonly LinePoints[];
}

export interface JourneyBandLayout {
	readonly rowLabels: {
		readonly steps: JourneyText;
		readonly experience: JourneyText;
		readonly continued: JourneyText | undefined;
		readonly pains: JourneyText | undefined;
		readonly opportunities: JourneyText | undefined;
	};
	readonly levels: readonly JourneyLevelLayout[];
	readonly baseline: readonly LinePoints[];
	readonly dividers: readonly { readonly stage: number; readonly points: LinePoints }[];
	readonly columns: readonly JourneyColumnLayout[];
	readonly curve: readonly Point[];
	readonly curveIn: LinePoints | undefined;
	readonly curveOut: LinePoints | undefined;
}

export interface JourneyLayout {
	readonly width: number;
	readonly height: number;
	/** Whether any card carries an actor or touchpoint. */
	readonly detailed: boolean;
	readonly title: JourneyText;
	readonly subtitles: readonly JourneyText[];
	readonly bands: readonly JourneyBandLayout[];
}

interface BandRows {
	readonly top: number;
	readonly cardsTop: number;
	readonly experienceTop: number;
	readonly painTop: number;
	readonly opportunityTop: number;
	readonly bottom: number;
}

const leftText = (text: Measured, left: number, top: number): JourneyText => ({
	text: text.text,
	x: round(left + text.width / 2),
	y: round(top + text.height / 2),
	maxWidth: text.width,
});

const centeredText = (text: Measured, x: number, y: number): JourneyText => ({
	text: text.text,
	x: round(x),
	y: round(y),
	maxWidth: text.width,
});

/** Where a score sits on a band's experience row: 5 at the top, 1 at the bottom. */
function scoreY(experienceTop: number, score: number, pitch: number): number {
	return experienceTop + EXPERIENCE_TOP_PAD + (JOURNEY_MAX_SCORE - score) * pitch;
}

function bandRows(plan: Plan): BandRows[] {
	let top = plan.top;
	return plan.bands.map((band) => {
		const cardsTop = top + band.headerHeight + ROW_GAP;
		const experienceTop = cardsTop + band.cardHeight + ROW_GAP;
		const painTop = experienceTop + experienceHeight(plan.pitch) + ROW_GAP;
		const opportunityTop = painTop + (band.painHeight > 0 ? band.painHeight + ROW_GAP : 0);
		const rows = {
			top,
			cardsTop,
			experienceTop,
			painTop,
			opportunityTop,
			bottom: top + band.height,
		};
		top = rows.bottom + BAND_GAP;
		return rows;
	});
}

function placeTitle(plan: Plan): Pick<JourneyLayout, "title" | "subtitles"> {
	let y = PADDING;
	const title = leftText(plan.title, PADDING, y);
	y += plan.title.height;
	const subtitles = plan.subtitles.map((line) => {
		y += 4;
		const placed = leftText(line, PADDING, y);
		y += line.height;
		return placed;
	});
	return { title, subtitles };
}

/** A face: its circle, two eyes and a mouth that smiles, sets flat or frowns with the score. */
function placeFace(center: Point, score: number): JourneyFace {
	const radius = FACE_SIZE / 2;
	const eye = (dx: number): JourneyBox => ({
		x: round(center.x + dx - 2),
		y: round(center.y - 6),
		width: 4,
		height: 4,
	});
	// Corners and middle of the mouth: the middle dips for a smile and rises for a frown.
	const bend = (score - JOURNEY_NEUTRAL_SCORE) * 2.5;
	const mouthY = center.y + 5 - bend / 2;
	return {
		center,
		circle: {
			x: round(center.x - radius),
			y: round(center.y - radius),
			width: FACE_SIZE,
			height: FACE_SIZE,
		},
		leftEye: eye(-4.5),
		rightEye: eye(4.5),
		mouth:
			bend === 0
				? [
						{ x: round(center.x - 5.5), y: round(mouthY) },
						{ x: round(center.x + 5.5), y: round(mouthY) },
					]
				: [
						{ x: round(center.x - 6), y: round(mouthY) },
						{ x: round(center.x), y: round(mouthY + bend) },
						{ x: round(center.x + 6), y: round(mouthY) },
					],
	};
}

function placeStep(
	diagram: JourneyDiagram,
	plan: Plan,
	band: BandPlan,
	rows: BandRows,
	column: StageColumn,
	offset: number,
	scoreBoxes: RuleBox[],
): JourneyStepLayout {
	const index = column.from + offset;
	const step = diagram.stages[column.stage]!.steps[index]!;
	const left = column.steps[offset]!;
	const centerX = left + plan.cardWidth / 2;
	const { label, details } = plan.texts[column.stage]![index]!;
	const center = {
		x: round(centerX),
		y: round(scoreY(rows.experienceTop, step.score, plan.pitch)),
	};
	const written = measure(`${step.score}`, 40, SCORE_FONT);
	const writtenY = center.y - FACE_SIZE / 2 - SCORE_GAP - written.height / 2;
	scoreBoxes.push({
		left: center.x - written.width / 2,
		top: writtenY - written.height / 2,
		right: center.x + written.width / 2,
		bottom: writtenY + written.height / 2,
	});
	return {
		stage: column.stage,
		index,
		card: { x: left, y: rows.cardsTop, width: plan.cardWidth, height: band.cardHeight },
		// The label is the card's own text. Where any card carries details, every label
		// stands at its card's top, so the row reads level; the details sit at the foot.
		label: {
			text: label.text,
			x: round(centerX),
			y: round(
				plan.detailed
					? rows.cardsTop + BOUND_INSET + label.height / 2
					: rows.cardsTop + band.cardHeight / 2,
			),
			maxWidth: plan.cardWidth - 2 * BOX_PAD_X,
		},
		details:
			details &&
			centeredText(
				details,
				centerX,
				rows.cardsTop + band.cardHeight - CARD_PAD_BOTTOM - details.height / 2,
			),
		face: placeFace(center, step.score),
		score: centeredText(written, center.x, writtenY),
	};
}

function placeNotes(
	column: StageColumn,
	stack: readonly Measured[],
	top: number,
): JourneyNoteLayout[] {
	let noteTop = top;
	return stack.map((note) => {
		const placed = {
			box: { x: column.x, y: noteTop, width: column.width, height: note.height },
			label: {
				text: note.text,
				x: round(column.x + column.width / 2),
				y: round(noteTop + note.height / 2),
				maxWidth: column.width - 2 * BOX_PAD_X,
			},
		};
		noteTop += note.height + NOTE_GAP;
		return placed;
	});
}

function placeColumns(
	diagram: JourneyDiagram,
	plan: Plan,
	band: BandPlan,
	rows: BandRows,
	scoreBoxes: RuleBox[],
): JourneyColumnLayout[] {
	return band.stages.map((column, position) => ({
		stage: column.stage,
		from: column.from,
		name: stageName(diagram, column),
		header: { x: column.x, y: rows.top, width: column.width, height: band.headerHeight },
		headerLabel: {
			text: band.header[position]!.text,
			x: round(column.x + column.width / 2),
			y: round(rows.top + band.headerHeight / 2),
			maxWidth: column.width - 2 * BOX_PAD_X,
		},
		steps: Array.from({ length: column.to - column.from }, (_, offset) =>
			placeStep(diagram, plan, band, rows, column, offset, scoreBoxes),
		),
		pains: placeNotes(column, band.pains[position]!, rows.painTop),
		opportunities: placeNotes(column, band.opportunities[position]!, rows.opportunityTop),
	}));
}

const ruleClearOfScores = (rule: LinePoints, scoreBoxes: readonly RuleBox[]): LinePoints[] =>
	ruleStretchesClearOfText(rule[0], rule[1], scoreBoxes) ?? [rule];

function placeRowLabels(
	plan: Plan,
	band: BandPlan,
	bandIndex: number,
	rows: BandRows,
): JourneyBandLayout["rowLabels"] {
	const { rowLabels } = plan;
	return {
		steps: leftText(rowLabels.steps, PADDING, rows.cardsTop + BOUND_INSET),
		experience: leftText(rowLabels.experience, PADDING, rows.experienceTop + 2),
		continued:
			bandIndex > 0
				? leftText(
						rowLabels.continued,
						PADDING,
						rows.experienceTop + 4 + rowLabels.experience.height,
					)
				: undefined,
		pains: band.painHeight > 0 ? leftText(rowLabels.pains, PADDING, rows.painTop + 9) : undefined,
		opportunities:
			band.opportunityHeight > 0
				? leftText(rowLabels.opportunities, PADDING, rows.opportunityTop + 9)
				: undefined,
	};
}

// The scale at the row's left, a label per level; faint rules mark every level but
// neutral, whose dashed baseline runs on its own.
function placeLevels(
	plan: Plan,
	band: BandPlan,
	rows: BandRows,
	scoreBoxes: readonly RuleBox[],
): JourneyLevelLayout[] {
	return plan.levels.map((label, index) => {
		const level = JOURNEY_MIN_SCORE + index;
		const y = round(scoreY(rows.experienceTop, level, plan.pitch));
		return {
			level,
			label: centeredText(label, plan.gridLeft - ROW_LABEL_GAP + 4 - label.width / 2, y),
			rule:
				level === JOURNEY_NEUTRAL_SCORE
					? []
					: ruleClearOfScores(
							[
								{ x: plan.gridLeft, y },
								{ x: band.right, y },
							],
							scoreBoxes,
						),
		};
	});
}

// A wrapped curve runs on: dashed out of a band toward the next step's score, and dashed
// into the next band from the last one's.
function curveRunOn(
	diagram: JourneyDiagram,
	plan: Plan,
	band: BandPlan,
	rows: BandRows,
	curve: readonly Point[],
): Pick<JourneyBandLayout, "curveIn" | "curveOut"> {
	const scores = diagram.stages.flatMap((stage) => stage.steps.map((step) => step.score));
	const first = band.stages[0]!;
	const before =
		diagram.stages.slice(0, first.stage).reduce((total, stage) => total + stage.steps.length, 0) +
		first.from;
	const previous = scores[before - 1];
	const next = scores[before + curve.length];
	return {
		curveIn:
			previous === undefined
				? undefined
				: [
						{ x: plan.gridLeft, y: round(scoreY(rows.experienceTop, previous, plan.pitch)) },
						curve[0]!,
					],
		curveOut:
			next === undefined
				? undefined
				: [
						curve.at(-1)!,
						{ x: band.right, y: round(scoreY(rows.experienceTop, next, plan.pitch)) },
					],
	};
}

function placeBand(
	diagram: JourneyDiagram,
	plan: Plan,
	bandIndex: number,
	rows: BandRows,
	columns: readonly JourneyColumnLayout[],
	scoreBoxes: readonly RuleBox[],
): JourneyBandLayout {
	const band = plan.bands[bandIndex]!;
	const baselineY = scoreY(rows.experienceTop, JOURNEY_NEUTRAL_SCORE, plan.pitch);
	const curve = columns.flatMap((column) => column.steps.map((step) => step.face.center));
	return {
		rowLabels: placeRowLabels(plan, band, bandIndex, rows),
		levels: placeLevels(plan, band, rows, scoreBoxes),
		baseline: ruleClearOfScores(
			[
				{ x: plan.gridLeft, y: baselineY },
				{ x: band.right, y: baselineY },
			],
			scoreBoxes,
		),
		dividers: band.stages.slice(1).map((column) => {
			const x = column.x - STAGE_GAP / 2;
			return {
				stage: column.stage,
				points: [
					{ x, y: rows.cardsTop },
					{ x, y: rows.bottom },
				],
			};
		}),
		columns,
		curve,
		...curveRunOn(diagram, plan, band, rows, curve),
	};
}

export function layoutJourneyDiagram(diagram: JourneyDiagram): JourneyLayout {
	clearMeasuredText();
	const plan = chooseJourneyPlan(diagram);
	clearMeasuredText();
	const rows = bandRows(plan);
	const scoreBoxes: RuleBox[] = [];
	const columns = plan.bands.map((band, index) =>
		placeColumns(diagram, plan, band, rows[index]!, scoreBoxes),
	);
	return {
		width: plan.width,
		height: plan.height,
		detailed: plan.detailed,
		...placeTitle(plan),
		bands: plan.bands.map((_, index) =>
			placeBand(diagram, plan, index, rows[index]!, columns[index]!, scoreBoxes),
		),
	};
}
