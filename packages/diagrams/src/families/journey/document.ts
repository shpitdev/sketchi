// Maintained fixture literals/factories are trusted: invalid fixture data is a startup defect, not user input.
import {
	Effect,
	Schema,
	Array as Arr,
	Option,
	Result,
	String as Str,
	MutableHashSet as Set,
	Predicate,
} from "effect";

import { cleanToolString } from "../../tool-text";
import { slug, take } from "../../ids";

import { DiagramStyle, SKETCHI_DIAGRAM_STYLE } from "@sketchi/drawing";

export const journeyDiagramType = "journey" as const;

/** Sentiment is a whole number from 1 (very negative) to 5 (very positive); 3 is neutral. */
export const JOURNEY_MIN_SCORE = 1;
export const JOURNEY_MAX_SCORE = 5;
export const JOURNEY_NEUTRAL_SCORE = 3;
/** Longer journeys stop reading as one map; split them into journeys of their own. */
export const JOURNEY_MAX_STAGES = 10;
export const JOURNEY_MAX_STEPS = 40;
export const JOURNEY_MAX_STAGE_STEPS = 8;
/** Pain points, and opportunities, per stage. */
const JOURNEY_MAX_NOTES = 4;
const JOURNEY_MAX_ACTORS = 8;
const JOURNEY_MAX_LABEL_LENGTH = 90;
const JOURNEY_MAX_STAGE_LENGTH = 40;
const JOURNEY_MAX_NOTE_LENGTH = 100;
/** An actor's or touchpoint's name. */
const JOURNEY_MAX_NAME_LENGTH = 32;
const JOURNEY_MAX_PERSONA_LENGTH = 80;
const JOURNEY_MAX_ISSUES = 20;

const SENTIMENTS = ["Very negative", "Negative", "Neutral", "Positive", "Very positive"] as const;

/** What a score means: 1 very negative, 3 neutral, 5 very positive. */
export function journeySentiment(score: number): (typeof SENTIMENTS)[number] {
	const index = Math.round(score) - JOURNEY_MIN_SCORE;
	return SENTIMENTS[Math.min(SENTIMENTS.length - 1, Math.max(0, index))]!;
}

/**
 * One thing the persona does or experiences, drawn as a card under its stage,
 * with a face on the experience curve at its score. Never coordinates.
 */
const JourneyStep = Schema.Struct({
	label: Schema.NonEmptyString,
	/** A whole number from 1 (very negative) to 5 (very positive); 3 is neutral. */
	score: Schema.Finite,
	/** Who acts, when the journey has more than its persona. */
	actor: Schema.optionalKey(Schema.NonEmptyString),
	/** Where it happens: the channel or touchpoint, such as Website, Email or Phone. */
	touchpoint: Schema.optionalKey(Schema.NonEmptyString),
}).annotate({ identifier: "JourneyStep" });

interface JourneyStep extends Schema.Schema.Type<typeof JourneyStep> {}

/** A column of the map: its steps in order, and the pain points and opportunities found there. */
const JourneyStage = Schema.Struct({
	name: Schema.NonEmptyString,
	steps: Schema.Array(JourneyStep).pipe(Schema.mutable),
	painPoints: Schema.optionalKey(Schema.Array(Schema.NonEmptyString).pipe(Schema.mutable)),
	opportunities: Schema.optionalKey(Schema.Array(Schema.NonEmptyString).pipe(Schema.mutable)),
}).annotate({ identifier: "JourneyStage" });

interface JourneyStage extends Schema.Schema.Type<typeof JourneyStage> {}

/**
 * The canonical user journey map: ordered stages of ordered steps, each scored
 * for sentiment, with optional pain points and opportunities per stage. The
 * renderer owns every coordinate. Every surface that accepts, generates,
 * renders or evaluates a journey map uses this shape.
 */
export const JourneyDocument = Schema.Struct({
	id: Schema.optionalKey(Schema.NonEmptyString),
	title: Schema.NonEmptyString,
	/** Whose journey it is, such as "Maya, a first-time buyer". */
	persona: Schema.optionalKey(Schema.NonEmptyString),
	/** The people and systems that act, in the order a legend lists them. */
	actors: Schema.optionalKey(Schema.Array(Schema.NonEmptyString).pipe(Schema.mutable)),
	stages: Schema.Array(JourneyStage).pipe(Schema.mutable, Schema.check(Schema.isMinLength(1))),
	style: DiagramStyle.pipe(
		Schema.withDecodingDefaultKey(Effect.succeed({ ...SKETCHI_DIAGRAM_STYLE })),
	),
});
export interface JourneyDocument extends Schema.Schema.Type<typeof JourneyDocument> {}

export const JourneyDiagram = JourneyDocument.mapFields((fields) => ({
	...fields,
	id: Schema.NonEmptyString,
	type: Schema.Literal(journeyDiagramType),
})).annotate({ identifier: "JourneyDiagram" });

export interface JourneyDiagram extends Schema.Schema.Type<typeof JourneyDiagram> {}

/** Clean authored text without reordering stages, steps, actors or notes. */
export function normalizeJourney(document: JourneyDocument): JourneyDiagram {
	const title = cleanToolString(document.title);
	const optional = (value: string | undefined) =>
		value === undefined ? undefined : cleanToolString(value) || undefined;
	const notes = (values: readonly string[] | undefined) =>
		Arr.filter(Arr.map(values ?? [], cleanToolString), (value) => value.length > 0);
	const actors = notes(document.actors);
	const persona = optional(document.persona);
	return {
		id: optional(document.id) ?? (slug(title) || "sketchi-journey-map"),
		title,
		type: journeyDiagramType,
		...(persona ? { persona } : {}),
		...(actors.length > 0 ? { actors } : {}),
		stages: Arr.map(document.stages, (stage) => {
			const painPoints = notes(stage.painPoints),
				opportunities = notes(stage.opportunities);
			return {
				name: cleanToolString(stage.name),
				steps: Arr.map(stage.steps, (step) => {
					const actor = optional(step.actor),
						touchpoint = optional(step.touchpoint);
					return {
						label: cleanToolString(step.label),
						score: step.score,
						...(actor ? { actor } : {}),
						...(touchpoint ? { touchpoint } : {}),
					};
				}),
				...(painPoints.length > 0 ? { painPoints } : {}),
				...(opportunities.length > 0 ? { opportunities } : {}),
			};
		}),
		style: { ...SKETCHI_DIAGRAM_STYLE },
	};
}

export const JourneyValidationIssueCodeSchema = Schema.Literals([
	"journey_too_large",
	"empty_journey_stage",
	"duplicate_journey_stage",
	"invalid_journey_score",
	"unknown_journey_actor",
	"duplicate_journey_actor",
	"journey_text_too_long",
	"unplaced_journey_entry",
]);
type JourneyValidationIssueCode = typeof JourneyValidationIssueCodeSchema.Type;

export const JourneyValidationIssue = Schema.Struct({
	code: JourneyValidationIssueCodeSchema,
	/** Dotted path into the diagram, for example `stages.[1].steps.[0].score`. */
	path: Schema.NonEmptyString,
	message: Schema.NonEmptyString,
	hint: Schema.NonEmptyString,
}).annotate({ identifier: "JourneyValidationIssue" });

export interface JourneyValidationIssue extends Schema.Schema.Type<typeof JourneyValidationIssue> {}

const sameName = (name: string) => Str.toLocaleLowerCase()(Str.trim(name));

/** The actors a journey names: its declared list, or every step's actor in first-use order. */
/**
 * The actors of one step: a step several actors share names them all,
 * "Customer, Agent". A declared actor whose own name holds a comma stays whole.
 */
export function journeyStepActors(actor: string, declared: readonly string[] = []): string[] {
	const parts = Str.split(actor, ",");
	const actors: string[] = [];
	// Each actor is the longest run of comma-separated parts that names a declared actor
	// ("Smith, Jane"), or a single part when none does.
	for (let start = 0; start < parts.length;) {
		let end = parts.length;
		while (
			end > start + 1 &&
			!Arr.some(
				declared,
				(known) =>
					sameName(known) ===
					sameName(Arr.join(Arr.take(Arr.drop(parts, start), end - start), ",")),
			)
		)
			end -= 1;
		const name = Str.trim(Arr.join(Arr.take(Arr.drop(parts, start), end - start), ","));
		if (name.length > 0) actors.push(name);
		start = end;
	}
	return actors;
}

/** The stage a pain point or opportunity written apart from every stage, and naming none, lands in. */
const JOURNEY_UNPLACED_STAGE = "(no stage)";

interface ValidationSheet {
	readonly diagram: JourneyDiagram;
	readonly issues: JourneyValidationIssue[];
	readonly declaredActors: Set.MutableHashSet<string>;
	readonly seenStageNames: Set.MutableHashSet<string>;
}

function addIssue(
	sheet: ValidationSheet,
	code: JourneyValidationIssueCode,
	path: string,
	message: string,
	hint: string,
): void {
	sheet.issues.push({ code, path, message, hint });
}

function checkLength(
	sheet: ValidationSheet,
	path: string,
	what: string,
	value: string | undefined,
	limit: number,
): void {
	if (value !== undefined && Str.trim(value).length > limit)
		addIssue(
			sheet,
			"journey_text_too_long",
			path,
			`${what} is longer than ${limit} characters.`,
			`Shorten it to at most ${limit} characters; keep the words the source uses.`,
		);
}

function sizeIssues(sheet: ValidationSheet): void {
	const { stages } = sheet.diagram;
	if (stages.length > JOURNEY_MAX_STAGES)
		addIssue(
			sheet,
			"journey_too_large",
			"stages",
			`A journey map holds at most ${JOURNEY_MAX_STAGES} stages; this one has ${stages.length}.`,
			"Merge neighboring stages, or split the journey into maps of their own.",
		);
	const steps = Arr.reduce(stages, 0, (total, stage) => total + stage.steps.length);
	if (steps > JOURNEY_MAX_STEPS)
		addIssue(
			sheet,
			"journey_too_large",
			"stages",
			`A journey map holds at most ${JOURNEY_MAX_STEPS} steps; this one has ${steps}.`,
			"Keep the steps the source states, or split the journey into maps of their own.",
		);
	checkLength(sheet, "persona", "The persona", sheet.diagram.persona, JOURNEY_MAX_PERSONA_LENGTH);
}

function actorIssues(sheet: ValidationSheet, actors: readonly string[]): void {
	if (actors.length > JOURNEY_MAX_ACTORS)
		addIssue(
			sheet,
			"journey_too_large",
			"actors",
			`A journey map names at most ${JOURNEY_MAX_ACTORS} actors; this one has ${actors.length}.`,
			"Keep the actors the source names.",
		);
	const seen = Set.empty<string>();
	Arr.forEach(actors, (actor, index) => {
		if (Set.has(seen, sameName(actor)))
			addIssue(
				sheet,
				"duplicate_journey_actor",
				`actors.[${index}]`,
				`Actor "${Str.trim(actor)}" is listed more than once.`,
				"List each actor once.",
			);
		Set.add(seen, sameName(actor));
		checkLength(
			sheet,
			`actors.[${index}]`,
			`Actor "${Str.trim(actor)}"`,
			actor,
			JOURNEY_MAX_NAME_LENGTH,
		);
	});
}

function stageIssues(sheet: ValidationSheet, stage: JourneyStage, path: string): void {
	const { stages } = sheet.diagram;
	const name = Str.trim(stage.name);
	if (Set.has(sheet.seenStageNames, sameName(name)))
		addIssue(
			sheet,
			"duplicate_journey_stage",
			`${path}.name`,
			`Stage "${name}" appears more than once.`,
			"Give each stage one entry and put all its steps there, in order.",
		);
	Set.add(sheet.seenStageNames, sameName(name));
	checkLength(sheet, `${path}.name`, `Stage "${name}"`, stage.name, JOURNEY_MAX_STAGE_LENGTH);
	const notes = (stage.painPoints?.length ?? 0) + (stage.opportunities?.length ?? 0);
	const placed = Arr.join(
		Arr.map(
			Arr.filter(
				stages,
				(other) => other.steps.length > 0 && other.name !== JOURNEY_UNPLACED_STAGE,
			),
			(other) => `"${Str.trim(other.name)}"`,
		),
		", ",
	);
	if (name === JOURNEY_UNPLACED_STAGE)
		// Steps or notes written apart from the stages that name none.
		addIssue(
			sheet,
			"unplaced_journey_entry",
			path,
			stage.steps.length + notes === 1
				? "A step or note names no stage."
				: `${stage.steps.length + notes} steps or notes name no stage.`,
			placed.length > 0
				? `Give each its stage, one of ${placed}, or list it under that stage.`
				: "Give each step its stage, or list the steps under stages: [{ name, steps }].",
		);
	else if (stage.steps.length === 0)
		addIssue(
			sheet,
			"empty_journey_stage",
			`${path}.steps`,
			notes > 0
				? `Stage "${name}" has pain points or opportunities but no steps.`
				: `Stage "${name}" has no steps.`,
			notes > 0 && placed.length > 0
				? `Put each note under the stage it belongs to: ${placed}; or give "${name}" its steps.`
				: "Give every stage at least one step, or drop the stage.",
		);
	if (stage.steps.length > JOURNEY_MAX_STAGE_STEPS)
		addIssue(
			sheet,
			"journey_too_large",
			`${path}.steps`,
			`Stage "${name}" has ${stage.steps.length} steps; a stage holds at most ${JOURNEY_MAX_STAGE_STEPS}.`,
			"Split the stage in two, or keep the steps the source states.",
		);
}

function stepIssues(sheet: ValidationSheet, step: JourneyStep, stepPath: string): void {
	const { actors } = sheet.diagram;
	const label = Str.trim(step.label);
	if (
		!Number.isInteger(step.score) ||
		step.score < JOURNEY_MIN_SCORE ||
		step.score > JOURNEY_MAX_SCORE
	)
		addIssue(
			sheet,
			"invalid_journey_score",
			`${stepPath}.score`,
			`Step "${label}" has score ${step.score}.`,
			"Use a whole number from 1 (very negative) to 5 (very positive); 3 is neutral.",
		);
	checkLength(
		sheet,
		`${stepPath}.label`,
		`Step "${Str.slice(0, 24)(label)}…"`,
		step.label,
		JOURNEY_MAX_LABEL_LENGTH,
	);
	const stepActors = step.actor === undefined ? [] : journeyStepActors(step.actor, actors ?? []);
	for (const actor of stepActors)
		checkLength(
			sheet,
			`${stepPath}.actor`,
			`Actor "${actor}" of "${label}"`,
			actor,
			JOURNEY_MAX_NAME_LENGTH,
		);
	checkLength(
		sheet,
		`${stepPath}.touchpoint`,
		`The touchpoint of "${label}"`,
		step.touchpoint,
		JOURNEY_MAX_NAME_LENGTH,
	);
	const unknown = Arr.filter(
		stepActors,
		(actor) => !Set.has(sheet.declaredActors, sameName(actor)),
	);
	if (actors !== undefined && unknown.length > 0)
		addIssue(
			sheet,
			"unknown_journey_actor",
			`${stepPath}.actor`,
			`Actor "${unknown[0]}" of step "${label}" is not one of the journey's actors.`,
			`Use one of ${Arr.join(
				Arr.map(actors, (actor) => `"${Str.trim(actor)}"`),
				", ",
			)}, or add the actor to actors; a step several actors share names them all, "A, B".`,
		);
}

function noteIssues(sheet: ValidationSheet, stage: JourneyStage, path: string): void {
	const name = Str.trim(stage.name);
	for (const kind of ["painPoints", "opportunities"] as const) {
		const notes = stage[kind] ?? [];
		const noun = kind === "painPoints" ? "pain points" : "opportunities";
		if (notes.length > JOURNEY_MAX_NOTES)
			addIssue(
				sheet,
				"journey_too_large",
				`${path}.${kind}`,
				`Stage "${name}" has ${notes.length} ${noun}; a stage holds at most ${JOURNEY_MAX_NOTES}.`,
				`Keep the ${noun} the source states, merging the closest ones.`,
			);
		Arr.forEach(notes, (note, index) =>
			checkLength(
				sheet,
				`${path}.${kind}.[${index}]`,
				`A ${Str.replace(/s$/u, "")(noun)} of "${name}"`,
				note,
				JOURNEY_MAX_NOTE_LENGTH,
			),
		);
	}
}

function getJourneyValidationIssues(diagram: JourneyDiagram): JourneyValidationIssue[] {
	const sheet: ValidationSheet = {
		diagram,
		issues: [],
		declaredActors: Set.fromIterable(Arr.map(diagram.actors ?? [], sameName)),
		seenStageNames: Set.empty<string>(),
	};
	sizeIssues(sheet);
	if (diagram.actors !== undefined) actorIssues(sheet, diagram.actors);
	Arr.forEach(diagram.stages, (stage, stageIndex) => {
		const path = `stages.[${stageIndex}]`;
		stageIssues(sheet, stage, path);
		Arr.forEach(stage.steps, (step, stepIndex) =>
			stepIssues(sheet, step, `${path}.steps.[${stepIndex}]`),
		);
		noteIssues(sheet, stage, path);
	});
	return Arr.take(sheet.issues, JOURNEY_MAX_ISSUES);
}

export class JourneyValidationError extends Schema.TaggedError<
	JourneyValidationError,
	{ readonly brand: unique symbol }
>()("JourneyValidationError", {
	message: Schema.String,
	issues: Schema.Array(JourneyValidationIssue),
}) {
	static fromIssues(issues: readonly JourneyValidationIssue[]): JourneyValidationError {
		return JourneyValidationError.make({
			issues,
			message: Option.match(Arr.head(issues), {
				onNone: () => "Journey map failed semantic validation.",
				onSome: (issue) => issue.message,
			}),
		});
	}
}

export function validateJourneyDiagram(
	diagram: JourneyDiagram,
): Result.Result<JourneyDiagram, JourneyValidationError> {
	const issues = getJourneyValidationIssues(diagram);
	return issues.length > 0
		? Result.fail(JourneyValidationError.fromIssues(issues))
		: Result.succeed(diagram);
}

export function parseJourneyDiagram(
	input: unknown,
): Result.Result<JourneyDiagram, Schema.SchemaError | JourneyValidationError> {
	return Result.flatMap(
		Schema.decodeUnknownResult(JourneyDiagram, { errors: "all" })(input),
		validateJourneyDiagram,
	);
}

const STAGE_LIST_KEYS = ["stages", "sections", "phases"];
const STAGE_NAME_KEYS = ["name", "title", "label", "stage", "section", "phase"];
const STEP_LIST_KEYS = ["steps", "tasks", "actions"];
const STEP_LABEL_KEYS = ["label", "task", "name", "title", "action", "step"];
const SCORE_KEYS = ["score", "sentiment", "emotion", "rating", "feeling", "mood", "satisfaction"];
const TOUCHPOINT_KEYS = ["touchpoint", "channel", "touchPoint", "via"];
const PAIN_KEYS = ["painPoints", "pain_points", "painpoints", "pains", "pain"];
const OPPORTUNITY_KEYS = ["opportunities", "opportunity", "ideas", "improvements"];
const NOTE_TEXT_KEYS = ["text", "label", "name", "title", "description"];

/** A name written as text or as `{ name }`. */
function nameOf(value: unknown): unknown {
	if (!Predicate.isObject(value)) return value;
	return value["name"] ?? value["label"] ?? value["title"] ?? value;
}

/** A score written as a numeric string reads as its number. */
function scoreOf(value: unknown): unknown {
	if (typeof value !== "string") return value;
	const number = Number(Str.trim(value));
	return Str.trim(value) !== "" && Number.isFinite(number) ? number : value;
}

/** Notes written as one string, a list of strings, or `{ text }` entries. */
function notesOf(value: unknown): unknown {
	const list = typeof value === "string" ? [value] : value;
	if (!Arr.isArray(list)) return list;
	return Arr.map(list, (note) => {
		if (!Predicate.isObject(note)) return note;
		for (const key of NOTE_TEXT_KEYS) if (typeof note[key] === "string") return note[key];
		return note;
	});
}

/** Mermaid's `Task: 5: Actor` written as one string. */
function stepFromText(text: string): unknown {
	const match = /^(.+?):\s*(-?\d+(?:\.\d+)?)\s*(?::\s*(.+))?$/u.exec(Str.trim(text));
	if (!match) return text;
	const actors =
		Arr.filter(
			Arr.map(Str.split(match[3] ?? "", ","), (actor) => Str.trim(actor)),
			Boolean,
		) ?? [];
	return {
		label: Str.trim(match[1]!),
		score: Number(match[2]),
		// Actors who share a step stay together, "Customer, Agent".
		...(actors.length > 0 ? { actor: Arr.join(actors, ", ") } : {}),
	};
}

function resolveStep(step: unknown): unknown {
	if (typeof step === "string") return stepFromText(step);
	if (!Predicate.isObject(step)) return step;
	const rest: Record<string, unknown> = { ...step };
	delete rest["stage"];
	const label = take(rest, STEP_LABEL_KEYS);
	const score = take(rest, SCORE_KEYS);
	const touchpoint = take(rest, TOUCHPOINT_KEYS);
	const listed = rest["actors"];
	// A list of actors is the step's actor, or the several who share it: "Customer, Agent".
	if (Arr.isArray(listed)) {
		const names = Arr.map(listed, nameOf);
		if (rest["actor"] === undefined && names.length > 0)
			rest["actor"] = Arr.every(names, (name) => typeof name === "string")
				? Arr.join(names, ", ")
				: names;
		delete rest["actors"];
	} else if (listed !== undefined && rest["actor"] === undefined) {
		rest["actor"] = listed;
		delete rest["actors"];
	}
	if (Predicate.isObject(rest["actor"])) rest["actor"] = nameOf(rest["actor"]);
	return {
		...rest,
		...(label === undefined ? {} : { label }),
		...(score === undefined ? {} : { score: scoreOf(score) }),
		...(touchpoint === undefined || touchpoint === "" ? {} : { touchpoint }),
	};
}

function resolveStage(stage: unknown): unknown {
	if (!Predicate.isObject(stage)) return stage;
	const rest: Record<string, unknown> = { ...stage };
	const name = take(rest, STAGE_NAME_KEYS);
	const steps = take(rest, STEP_LIST_KEYS);
	const pains = take(rest, PAIN_KEYS);
	const opportunities = take(rest, OPPORTUNITY_KEYS);
	return {
		...rest,
		...(name === undefined ? {} : { name }),
		...(steps === undefined
			? {}
			: { steps: Arr.isArray(steps) ? Arr.map(steps, resolveStep) : steps }),
		...(pains === undefined ? {} : { painPoints: notesOf(pains) }),
		...(opportunities === undefined ? {} : { opportunities: notesOf(opportunities) }),
	};
}

/**
 * Read the ways people write a journey into the canonical shape: Mermaid's
 * `sections` of `tasks` (also `Task: 5: Actor` strings), `title` for a stage's
 * name, `task` for a step's label, `sentiment` or `emotion` for its score
 * (numeric strings too), `channel` for its touchpoint, a list of one actor,
 * `pains` and `ideas` for a stage's notes, a persona written as `{ name,
 * description }`, actors written as `{ name }`, and flat `steps` (and notes)
 * that each name their `stage`, grouped in first-use order.
 */
export function resolveJourneyShorthand(input: unknown): unknown {
	if (!Predicate.isObject(input)) return input;
	const rest: Record<string, unknown> = { ...input };
	const listed = take(rest, STAGE_LIST_KEYS);
	const flatSteps = take(rest, STEP_LIST_KEYS);
	const flatPains = take(rest, PAIN_KEYS);
	const flatOpportunities = take(rest, OPPORTUNITY_KEYS);
	let stages: unknown = Arr.isArray(listed) ? Arr.map(listed, resolveStage) : listed;
	// Steps written flat group under the stages they name, in first-use order. One naming
	// no stage lands in a stage of its own, which validation rejects naming the stages it
	// may use; a step is never dropped.
	const flat =
		flatSteps === undefined ? undefined : Arr.isArray(flatSteps) ? flatSteps : [flatSteps];
	if (flat && (stages === undefined || Arr.isArray(stages))) {
		const groups: unknown[] =
			stages === undefined
				? []
				: Arr.map(stages, (stage) => (Predicate.isObject(stage) ? { ...stage } : stage));
		for (const step of flat) {
			const named = Predicate.isObject(step) ? nameOf(step["stage"]) : undefined;
			const stageName =
				typeof named === "string" && Str.trim(named).length > 0 ? named : JOURNEY_UNPLACED_STAGE;
			let group = Option.getOrUndefined(
				Arr.findFirst(
					Arr.filter(groups, Predicate.isObject),
					(entry) => entry["name"] === stageName,
				),
			);
			if (!group) {
				group = { name: stageName, steps: [] };
				groups.push(group);
			}
			const steps = group["steps"];
			if (steps !== undefined && !Arr.isArray(steps)) continue;
			group["steps"] = [...(steps ?? []), resolveStep(step)];
		}
		stages = groups;
	}
	// Notes written apart from the stages go under the stage each names. One naming a stage
	// the journey lacks, or none, lands in a stage of its own with no steps, which
	// validation rejects naming the stages it may use; a note is never dropped.
	for (const [kind, entries] of [
		["painPoints", flatPains],
		["opportunities", flatOpportunities],
	] as const) {
		if (entries === undefined || !Arr.isArray(stages)) continue;
		for (const note of Arr.isArray(entries) ? entries : [entries]) {
			const named = Predicate.isObject(note) ? nameOf(note["stage"]) : undefined;
			const stageName =
				typeof named === "string" && Str.trim(named).length > 0 ? named : JOURNEY_UNPLACED_STAGE;
			let stage = Option.getOrUndefined(
				Arr.findFirst(
					Arr.filter(stages, Predicate.isObject),
					(entry) => entry["name"] === stageName,
				),
			);
			if (!stage) {
				stage = { name: stageName, steps: [] };
				stages.push(stage);
			}
			const text = Predicate.isObject(note) ? notesOf([note]) : [note];
			const current = stage[kind];
			if (current !== undefined && !Arr.isArray(current)) continue;
			stage[kind] = [...(current ?? []), ...(Arr.isArray(text) ? text : [text])];
		}
	}
	const persona = rest["persona"];
	if (Predicate.isObject(persona)) {
		const name = persona["name"];
		const about = persona["description"] ?? persona["role"] ?? persona["summary"];
		rest["persona"] =
			typeof name === "string" && typeof about === "string" ? `${name}, ${about}` : (name ?? about);
	}
	if (Arr.isArray(rest["actors"])) rest["actors"] = Arr.map(rest["actors"], nameOf);
	return { ...rest, ...(stages === undefined ? {} : { stages }) };
}

export const journeyFixture = parseJourneyDiagram({
	id: "online-purchase-journey",
	title: "Online purchase journey",
	type: journeyDiagramType,
	persona: "Maya, a first-time buyer",
	stages: [
		{
			name: "Discover",
			steps: [
				{ label: "Sees an ad for running shoes", score: 4, touchpoint: "Instagram" },
				{ label: "Reads reviews", score: 3, touchpoint: "Website" },
			],
			painPoints: ["Reviews are hard to filter"],
			opportunities: ["Highlight reviews by runners"],
		},
		{
			name: "Purchase",
			steps: [
				{ label: "Adds shoes to cart", score: 4, touchpoint: "Website" },
				{ label: "Creates an account to pay", score: 2, touchpoint: "Website" },
				{ label: "Pays by card", score: 3, touchpoint: "Website" },
			],
			painPoints: ["Forced account creation", "Shipping cost shown late"],
			opportunities: ["Offer guest checkout"],
		},
		{
			name: "Delivery",
			steps: [
				{ label: "Waits for the parcel", score: 2, touchpoint: "Email" },
				{ label: "Unboxes the shoes", score: 5 },
			],
			opportunities: ["Send live tracking updates"],
		},
	],
}).pipe(Result.getOrThrow);

/** Counts and domain nouns shown by generation consumers. */
export function counts(diagram: JourneyDiagram) {
	return {
		nodeCount: Arr.reduce(diagram.stages, 0, (total, stage) => total + stage.steps.length),
		nodeNoun: "steps",
		edgeCount: diagram.stages.length,
		edgeNoun: "stages",
	};
}
