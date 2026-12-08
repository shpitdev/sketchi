import {
	JOURNEY_MAX_SCORE,
	JOURNEY_MIN_SCORE,
	JOURNEY_NEUTRAL_SCORE,
	type JourneyDiagram,
} from "../document";
import {
	estimateTextWidth,
	LONG_WORD_UNITS,
	textLineUnits,
	wrapTextToWidth,
} from "@sketchi/drawing";

export const PADDING = 40;
export const LINE_HEIGHT = 1.25;
/** The canvas checks a bound label at this line height, with 18 px of padding. */
const CHECK_LINE_HEIGHT = 1.35;
export const TITLE_FONT = 20;
export const SUBTITLE_FONT = 14;
export const STAGE_FONT = 16;
export const LABEL_FONT = 15;
export const DETAIL_FONT = 13;
export const NOTE_FONT = 13;
export const ROW_FONT = 14;
export const SCALE_FONT = 12;
export const SCORE_FONT = 12;

/** Text keeps this far from a box's sides; Excalidraw's bound-text rules need 12. */
export const BOX_PAD_X = 12;
export const CARD_PAD_BOTTOM = 6;
const LABEL_GAP = 6;
const CARD_MIN_WIDTH = 128;
const CARD_MAX_WIDTH = 220;
const MAX_LABEL_LINES = 4;
const CARD_WIDTH_STEP = 4;
const STEP_GAP = 12;
export const STAGE_GAP = 28;
export const ROW_GAP = 14;
export const NOTE_GAP = 8;
export const BAND_GAP = 44;
const TITLE_GAP = 18;
const HEADER_MIN_HEIGHT = 40;
export const FACE_SIZE = 28;
const LEVEL_PITCHES = [34, 40, 46] as const;
export const SCORE_GAP = 2;
const SCORE_HEIGHT = Math.ceil(SCORE_FONT * 1.25);
export const EXPERIENCE_TOP_PAD = FACE_SIZE / 2 + SCORE_GAP + SCORE_HEIGHT + 4;
const EXPERIENCE_PAD = FACE_SIZE / 2 + 6;
export const experienceHeight = (pitch: number) =>
	EXPERIENCE_TOP_PAD + EXPERIENCE_PAD + (JOURNEY_MAX_SCORE - JOURNEY_MIN_SCORE) * pitch;
export const ROW_LABEL_GAP = 16;
export const JOURNEY_MAX_ASPECT = 2.45;
/** The CLI's PNG ceiling in square units, with room for its 64-unit title banner. */
const MAX_AREA = 6_291_456;
/** A readability limit, well under the canvas's element limit. */
export const JOURNEY_MAX_ELEMENTS = 600;
const BANNER_HEIGHT = 64;

export interface Measured {
	readonly text: string;
	readonly width: number;
	readonly height: number;
}

const lineCount = (text: string) => text.split("\n").length;
const textHeight = (text: string, fontSize: number) =>
	Math.ceil(lineCount(text) * fontSize * LINE_HEIGHT);
const boundHeight = (text: string, fontSize: number) =>
	Math.ceil(lineCount(text) * fontSize * CHECK_LINE_HEIGHT) + 18;

function balancedWrap(text: string, maxWidth: number, fontSize: number): string {
	const wrapped = wrapToWidth(text, maxWidth, fontSize);
	if (lineCount(wrapped) === 1) return wrapped;
	const widestWord = Math.max(...text.split(" ").map((word) => (unitsOf(word) * fontSize) / 100));
	let low = Math.max(fontSize, Math.min(maxWidth, Math.floor(widestWord)) - 1);
	let high = maxWidth;
	while (high - low > 1) {
		const middle = Math.floor((low + high) / 2);
		if (lineCount(wrapToWidth(text, middle, fontSize)) <= lineCount(wrapped)) high = middle;
		else low = middle;
	}
	return wrapToWidth(text, high, fontSize);
}

const wordUnits = new Map<string, number>();
const SPACE_UNITS = textLineUnits(" ");

function unitsOf(word: string): number {
	const known = wordUnits.get(word);
	if (known !== undefined) return known;
	const units = textLineUnits(word);
	wordUnits.set(word, units);
	return units;
}

/**
 * Must break exactly as `wrapTextToWidth` does, from word advances measured once; any text
 * it cannot match takes the shared path.
 */
function wrapToWidth(text: string, maxWidth: number, fontSize: number): string {
	const maxUnits = Math.floor((maxWidth * 100) / fontSize + 1e-6);
	const words = text.split(" ");
	const units = words.map(unitsOf);
	// A Latin word wider than a line stays whole on a line of its own, as the shared wrap
	// keeps it; any other overlong word, a line break or a mark that would join the space
	// before it takes the shared path.
	if (
		text.includes("\n") ||
		/(^| )\p{M}/u.test(text) ||
		words.some(
			(word, index) =>
				units[index]! > maxUnits &&
				(units[index]! > LONG_WORD_UNITS || !/^[\u0021-\u007e\u00a1-\u024f]+$/u.test(word)),
		)
	)
		return wrapTextToWidth(text, maxWidth, fontSize);
	const total = units.reduce((sum, value) => sum + value, (words.length - 1) * SPACE_UNITS);
	if (total <= maxUnits) return text;
	const lines: string[] = [];
	let current = "";
	let currentUnits = 0;
	words.forEach((word, index) => {
		if (units[index]! > maxUnits) {
			if (current) lines.push(current);
			lines.push(word);
			current = "";
			currentUnits = 0;
			return;
		}
		const candidate = current ? currentUnits + SPACE_UNITS + units[index]! : units[index]!;
		if (candidate <= maxUnits) {
			current = current ? `${current} ${word}` : word;
			currentUnits = candidate;
			return;
		}
		lines.push(current);
		current = word;
		currentUnits = units[index]!;
	});
	if (current) lines.push(current);
	return lines.join("\n");
}

const widestPiece = (text: string, fontSize: number) => measure(text, 1, fontSize).width;

const measured = new Map<string, Measured>();

export function measure(text: string, maxWidth: number, fontSize: number): Measured {
	const key = `${fontSize}|${maxWidth}|${text}`;
	const known = measured.get(key);
	if (known) return known;
	const wrapped = balancedWrap(text.trim(), maxWidth, fontSize);
	const result = {
		text: wrapped,
		width: Math.ceil(estimateTextWidth(wrapped, fontSize)),
		height: textHeight(wrapped, fontSize),
	};
	measured.set(key, result);
	return result;
}

export const round = (value: number) => Math.round(value * 100) / 100;

interface StepText {
	readonly label: Measured;
	readonly details: Measured | undefined;
}

function stepDetails(
	step: JourneyDiagram["stages"][number]["steps"][number],
	textWidth: number,
): Measured | undefined {
	const parts = [step.actor, step.touchpoint]
		.map((part) => part?.trim())
		.filter((part): part is string => part !== undefined && part.length > 0);
	if (parts.length === 0) return undefined;
	const joined = parts.join(" · ");
	const oneLine = measure(joined, textWidth, DETAIL_FONT);
	if (parts.length === 1 || lineCount(oneLine.text) === 1) return oneLine;
	const text = parts.map((part) => measure(part, textWidth, DETAIL_FONT).text).join("\n");
	return {
		text,
		width: Math.ceil(estimateTextWidth(text, DETAIL_FONT)),
		height: textHeight(text, DETAIL_FONT),
	};
}

function stepTexts(diagram: JourneyDiagram, cardWidth: number): StepText[][] {
	const textWidth = cardWidth - 2 * BOX_PAD_X;
	return diagram.stages.map((stage) =>
		stage.steps.map((step) => ({
			label: measure(step.label, textWidth, LABEL_FONT),
			details: stepDetails(step, textWidth),
		})),
	);
}

/** Excalidraw's inset from a container's edge to its bound text. */
export const BOUND_INSET = 5;

function cardHeight(texts: readonly StepText[][]): number {
	return Math.max(
		48,
		...texts
			.flat()
			.map(({ label, details }) =>
				Math.max(
					boundHeight(label.text, LABEL_FONT),
					details ? BOUND_INSET + label.height + LABEL_GAP + details.height + CARD_PAD_BOTTOM : 0,
				),
			),
	);
}

function wordsFit(texts: readonly StepText[][], width: number): boolean {
	return texts
		.flat()
		.every(
			({ label, details }) =>
				label.width <= width - 2 * BOX_PAD_X &&
				(details === undefined || details.width <= width - 2 * BOX_PAD_X),
		);
}

function cardWidths(diagram: JourneyDiagram): { narrowest: number; needed: number } {
	const lines = (texts: StepText[][]) =>
		texts
			.flat()
			.map(
				({ label, details }) =>
					lineCount(label.text) * 10 + (details ? lineCount(details.text) : 0),
			);
	const widest = lines(stepTexts(diagram, CARD_MAX_WIDTH));
	let narrowest: number | undefined;
	for (let width = CARD_MIN_WIDTH; width < CARD_MAX_WIDTH; width += CARD_WIDTH_STEP) {
		const texts = stepTexts(diagram, width);
		if (!wordsFit(texts, width)) continue;
		if (
			narrowest === undefined &&
			texts.flat().every(({ label }) => lineCount(label.text) <= MAX_LABEL_LINES)
		)
			narrowest = width;
		if (lines(texts).every((count, index) => count <= widest[index]!))
			return { narrowest: narrowest ?? width, needed: width };
	}
	return { narrowest: narrowest ?? CARD_MAX_WIDTH, needed: CARD_MAX_WIDTH };
}

interface Segment {
	readonly stage: number;
	readonly from: number;
	readonly to: number;
}

function partitionStages(stepCounts: readonly number[], count: number): Segment[][] {
	const width = (run: readonly number[]) =>
		run.reduce((total, stage) => total + stepCounts[stage]!, 0) +
		((run.length - 1) * STAGE_GAP) / (CARD_MIN_WIDTH + STEP_GAP);
	const stages = stepCounts.length;
	let best: { runs: number[][]; key: number[] } | undefined;
	// Every way to cut the stages into `count` runs: at most C(9, 4) = 126 for ten stages.
	const cuts = (from: number, left: number): number[][] =>
		left === 0
			? [[]]
			: Array.from({ length: stages - left - from + 1 }, (_, offset) => from + offset).flatMap(
					(cut) => cuts(cut + 1, left - 1).map((rest) => [cut, ...rest]),
				);
	for (const cut of cuts(1, count - 1)) {
		const bounds = [0, ...cut, stages];
		const runs = bounds
			.slice(1)
			.map((end, index) =>
				Array.from({ length: end - bounds[index]! }, (_, stage) => bounds[index]! + stage),
			);
		const widths = runs.map(width);
		const candidate = {
			runs,
			key: [
				Math.max(...widths),
				widths.reduce((total, value) => total + value * value, 0),
				...widths.map((value) => -value),
			],
		};
		const order = best?.key.findIndex(
			(value, index) => Math.abs(value - candidate.key[index]!) > 1e-9,
		);
		if (!best || (order !== undefined && order >= 0 && candidate.key[order]! < best.key[order]!))
			best = candidate;
	}
	return best!.runs.map((run) => run.map((stage) => ({ stage, from: 0, to: stepCounts[stage]! })));
}

function splitStages(stepCounts: readonly number[], count: number): Segment[][] {
	const total = stepCounts.reduce((sum, steps) => sum + steps, 0);
	const capacity = Math.max(1, Math.ceil(total / count));
	const bands: Segment[][] = [[]];
	let room = capacity;
	stepCounts.forEach((steps, stage) => {
		let from = 0;
		while (from < steps) {
			const left = steps - from;
			const band = bands.at(-1)!;
			if (left <= room) {
				band.push({ stage, from, to: steps });
				room -= left;
				from = steps;
			} else if (band.length > 0 && from === 0 && left <= capacity) {
				bands.push([]);
				room = capacity;
			} else {
				if (room > 0) {
					band.push({ stage, from, to: from + room });
					from += room;
				}
				bands.push([]);
				room = capacity;
			}
		}
	});
	return bands.filter((band) => band.length > 0);
}

export interface StageColumn {
	readonly stage: number;
	readonly from: number;
	readonly to: number;
	readonly x: number;
	readonly width: number;
	readonly steps: readonly number[];
}

export interface BandPlan {
	readonly stages: readonly StageColumn[];
	readonly right: number;
	readonly cardHeight: number;
	readonly headerHeight: number;
	readonly header: readonly Measured[];
	readonly pains: readonly (readonly Measured[])[];
	readonly opportunities: readonly (readonly Measured[])[];
	readonly painHeight: number;
	readonly opportunityHeight: number;
	readonly height: number;
}

interface RowLabels {
	readonly steps: Measured;
	readonly experience: Measured;
	readonly pains: Measured;
	readonly opportunities: Measured;
	readonly continued: Measured;
}

export interface Plan {
	readonly cardWidth: number;
	readonly pitch: number;
	readonly elements: number;
	readonly detailed: boolean;
	readonly texts: readonly StepText[][];
	readonly bands: readonly BandPlan[];
	readonly title: Measured;
	readonly subtitles: readonly Measured[];
	readonly rowLabels: RowLabels;
	readonly levels: readonly Measured[];
	readonly gridLeft: number;
	readonly top: number;
	readonly width: number;
	readonly height: number;
}

export const stageName = (diagram: JourneyDiagram, column: Pick<StageColumn, "stage" | "from">) =>
	column.from === 0
		? diagram.stages[column.stage]!.name.trim()
		: `${diagram.stages[column.stage]!.name.trim()} (continued)`;

function noteStack(notes: readonly string[] | undefined, width: number): Measured[] {
	return (notes ?? []).map((note) => {
		const text = measure(note, width - 2 * BOX_PAD_X, NOTE_FONT);
		return { ...text, height: boundHeight(text.text, NOTE_FONT) };
	});
}

const stackHeight = (notes: readonly Measured[]) =>
	notes.reduce((total, note) => total + note.height, 0) + Math.max(0, notes.length - 1) * NOTE_GAP;

function rowLabelTexts(): RowLabels {
	return {
		steps: measure("Steps", 200, ROW_FONT),
		experience: measure("Experience", 200, ROW_FONT),
		pains: measure("Pain points", 200, ROW_FONT),
		opportunities: measure("Opportunities", 200, ROW_FONT),
		continued: measure("continued", 200, SCALE_FONT),
	};
}

function levelLabelTexts(): Measured[] {
	return Array.from({ length: JOURNEY_MAX_SCORE - JOURNEY_MIN_SCORE + 1 }, (_, index) => {
		const level = JOURNEY_MIN_SCORE + index;
		return measure(
			level === JOURNEY_NEUTRAL_SCORE ? `${level} · Neutral` : `${level}`,
			200,
			SCALE_FONT,
		);
	});
}

function headerColumnWidth(
	diagram: JourneyDiagram,
	rowLabels: RowLabels,
	levels: readonly Measured[],
): number {
	const anyPains = diagram.stages.some((stage) => (stage.painPoints?.length ?? 0) > 0);
	const anyOpportunities = diagram.stages.some((stage) => (stage.opportunities?.length ?? 0) > 0);
	return (
		Math.max(
			rowLabels.steps.width,
			rowLabels.experience.width,
			...levels.map((level) => level.width),
			anyPains ? rowLabels.pains.width : 0,
			anyOpportunities ? rowLabels.opportunities.width : 0,
		) + ROW_LABEL_GAP
	);
}

function stageColumns(
	diagram: JourneyDiagram,
	segments: readonly Segment[],
	cardWidth: number,
	gridLeft: number,
): { stages: StageColumn[]; right: number } {
	let x = gridLeft;
	const stages = segments.map(({ stage, from, to }): StageColumn => {
		const count = to - from;
		const stepsWidth = count * cardWidth + (count - 1) * STEP_GAP;
		const notes =
			from === 0
				? [
						...(diagram.stages[stage]!.painPoints ?? []),
						...(diagram.stages[stage]!.opportunities ?? []),
					]
				: [];
		const width = Math.max(
			stepsWidth,
			widestPiece(stageName(diagram, { stage, from }), STAGE_FONT) + 2 * BOX_PAD_X,
			...notes.map((note) => widestPiece(note, NOTE_FONT) + 2 * BOX_PAD_X),
		);
		const inset = (width - stepsWidth) / 2;
		const column = {
			stage,
			from,
			to,
			x,
			width,
			steps: Array.from({ length: count }, (_, index) =>
				round(x + inset + index * (cardWidth + STEP_GAP)),
			),
		};
		x += width + STAGE_GAP;
		return column;
	});
	return { stages, right: x - STAGE_GAP };
}

function bandPlan(
	diagram: JourneyDiagram,
	segments: readonly Segment[],
	texts: readonly StepText[][],
	cardWidth: number,
	gridLeft: number,
	pitch: number,
): BandPlan {
	const { stages, right } = stageColumns(diagram, segments, cardWidth, gridLeft);
	const header = stages.map((column) =>
		measure(stageName(diagram, column), column.width - 2 * BOX_PAD_X, STAGE_FONT),
	);
	const headerHeight = Math.max(
		HEADER_MIN_HEIGHT,
		...header.map((name) => boundHeight(name.text, STAGE_FONT)),
	);
	const pains = stages.map((column) =>
		column.from === 0 ? noteStack(diagram.stages[column.stage]!.painPoints, column.width) : [],
	);
	const opportunities = stages.map((column) =>
		column.from === 0 ? noteStack(diagram.stages[column.stage]!.opportunities, column.width) : [],
	);
	const height = cardHeight(
		stages.map((column) => texts[column.stage]!.slice(column.from, column.to)),
	);
	const painHeight = Math.max(0, ...pains.map(stackHeight));
	const opportunityHeight = Math.max(0, ...opportunities.map(stackHeight));
	return {
		stages,
		right,
		cardHeight: height,
		headerHeight,
		header,
		pains,
		opportunities,
		painHeight,
		opportunityHeight,
		height:
			headerHeight +
			ROW_GAP +
			height +
			ROW_GAP +
			experienceHeight(pitch) +
			(painHeight > 0 ? ROW_GAP + painHeight : 0) +
			(opportunityHeight > 0 ? ROW_GAP + opportunityHeight : 0),
	};
}

function titleTexts(
	diagram: JourneyDiagram,
	contentWidth: number,
): { title: Measured; subtitles: Measured[] } {
	const title = measure(diagram.title, Math.max(contentWidth, 360), TITLE_FONT);
	const subtitles = [
		diagram.persona === undefined ? undefined : `Persona: ${diagram.persona.trim()}`,
		diagram.actors === undefined || diagram.actors.length === 0
			? undefined
			: `Actors: ${diagram.actors.map((actor) => actor.trim()).join(", ")}`,
	]
		.filter((line): line is string => line !== undefined)
		.map((line) => measure(line, Math.max(contentWidth, 360), SUBTITLE_FONT));
	return { title, subtitles };
}

// Every band repeats its row labels, scale and rules, so a placement of many bands can
// outgrow JOURNEY_MAX_ELEMENTS.
function elementCount(
	diagram: JourneyDiagram,
	texts: readonly StepText[][],
	subtitles: readonly Measured[],
	bands: readonly BandPlan[],
): number {
	return (
		1 +
		subtitles.length +
		texts.flat().reduce((total, text) => total + (text.details ? 8 : 7), 0) +
		2 *
			diagram.stages.reduce(
				(total, stage) =>
					total + (stage.painPoints?.length ?? 0) + (stage.opportunities?.length ?? 0),
				0,
			) +
		bands.reduce(
			(total, band, index) =>
				total +
				4 * band.stages.length +
				(band.painHeight > 0 ? 1 : 0) +
				(band.opportunityHeight > 0 ? 1 : 0) +
				(index > 0 ? 4 : 2) +
				(index < bands.length - 1 ? 1 : 0) +
				14,
			0,
		)
	);
}

function planJourney(
	diagram: JourneyDiagram,
	cardWidth: number,
	partition: readonly (readonly Segment[])[],
	pitch: number,
): Plan {
	const texts = stepTexts(diagram, cardWidth);
	const rowLabels = rowLabelTexts();
	const levels = levelLabelTexts();
	const gridLeft = PADDING + headerColumnWidth(diagram, rowLabels, levels);
	const bands = partition.map((segments) =>
		bandPlan(diagram, segments, texts, cardWidth, gridLeft, pitch),
	);
	const gridRight = Math.max(...bands.map((band) => band.right));
	const { title, subtitles } = titleTexts(diagram, gridRight - PADDING);
	const top =
		PADDING +
		title.height +
		subtitles.reduce((total, line) => total + 4 + line.height, 0) +
		TITLE_GAP;
	const bandsHeight =
		bands.reduce((total, band) => total + band.height, 0) + (bands.length - 1) * BAND_GAP;
	return {
		cardWidth,
		pitch,
		elements: elementCount(diagram, texts, subtitles, bands),
		detailed: texts.flat().some((text) => text.details !== undefined),
		texts,
		bands,
		title,
		subtitles,
		rowLabels,
		levels,
		gridLeft,
		top,
		width: Math.ceil(
			Math.max(gridRight, PADDING + title.width, ...subtitles.map((line) => PADDING + line.width)) +
				PADDING,
		),
		height: Math.ceil(top + bandsHeight + PADDING),
	};
}

const aspectOf = (plan: Plan) => (plan.width - 2 * PADDING) / (plan.height - 2 * PADDING);
const fits = (plan: Plan) =>
	plan.elements <= JOURNEY_MAX_ELEMENTS &&
	plan.width * (plan.height + BANNER_HEIGHT) <= MAX_AREA &&
	aspectOf(plan) <= JOURNEY_MAX_ASPECT;
const MIN_ASPECT = 0.8;
const excessOf = (plan: Plan): readonly [number, number] => [
	Math.max(0, plan.elements - JOURNEY_MAX_ELEMENTS),
	Math.max(0, plan.width * (plan.height + BANNER_HEIGHT) - MAX_AREA) / MAX_AREA +
		Math.max(0, aspectOf(plan) - JOURNEY_MAX_ASPECT) / JOURNEY_MAX_ASPECT +
		Math.max(0, MIN_ASPECT - aspectOf(plan)) / MIN_ASPECT,
];

export function chooseJourneyPlan(diagram: JourneyDiagram): Plan {
	const { narrowest, needed } = cardWidths(diagram);
	const stepCounts = diagram.stages.map((stage) => stage.steps.length);
	const total = stepCounts.reduce((sum, steps) => sum + steps, 0);
	let nearest: { plan: Plan; excess: readonly [number, number] } | undefined;
	const tried = new Set<string>();
	const attempt = (partition: Segment[][], pitches: readonly number[]) => {
		const key = JSON.stringify(partition);
		if (tried.has(key)) return undefined;
		tried.add(key);
		for (const pitch of pitches)
			for (let width = needed; width >= narrowest; width -= CARD_WIDTH_STEP) {
				const plan = planJourney(diagram, width, partition, pitch);
				const excess = excessOf(plan);
				if (fits(plan)) return plan;
				if (
					!nearest ||
					excess[0] < nearest.excess[0] ||
					(excess[0] === nearest.excess[0] && excess[1] < nearest.excess[1])
				)
					nearest = { plan, excess };
			}
		return undefined;
	};
	for (let bands = 1; bands <= diagram.stages.length; bands += 1) {
		const plan = attempt(
			partitionStages(stepCounts, bands),
			bands === 1 ? LEVEL_PITCHES : LEVEL_PITCHES.slice(0, 1),
		);
		if (plan) return plan;
	}
	for (let bands = 2; bands <= total; bands += 1) {
		const plan = attempt(splitStages(stepCounts, bands), LEVEL_PITCHES.slice(0, 1));
		if (plan) return plan;
	}
	return nearest!.plan;
}

export function clearMeasuredText(): void {
	measured.clear();
	wordUnits.clear();
}
