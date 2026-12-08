// Maintained fixture literals/factories are trusted: invalid fixture data is a startup defect, not user input.
import { Effect, Schema, Array as Arr, Option, Result, Predicate } from "effect";
import { cleanToolString } from "../../tool-text";
import { slug, uniqueId } from "../../ids";

import { DiagramStyle, SKETCHI_DIAGRAM_STYLE } from "@sketchi/drawing";

const stateMachineDiagramType = "state-machine" as const;

/**
 * A named state, a final state (ending in a bullseye) or a choice
 * pseudostate (a diamond whose outgoing transitions carry guards).
 */
const STATE_MACHINE_STATE_KINDS = ["state", "final", "choice"] as const;
const STATE_MACHINE_DIRECTIONS = ["TB", "LR"] as const;

/** Larger machines stop reading as one diagram; split them instead. */
const STATE_MACHINE_MAX_STATES = 30;
const STATE_MACHINE_MAX_TRANSITIONS = 60;
const STATE_MACHINE_MAX_COMPOSITES = 6;
const STATE_MACHINE_MAX_ISSUES = 20;

const StateMachineStateKindSchema = Schema.Literals(STATE_MACHINE_STATE_KINDS);
export type StateMachineStateKind = typeof StateMachineStateKindSchema.Type;

/**
 * One state. A state that other states name as `parent` is a composite: it is
 * drawn as a frame around them, and its `initial` names the substate it enters
 * first. Composites hold states but never another composite.
 */
export const StateMachineState = Schema.Struct({
	id: Schema.NonEmptyString,
	/** Omitted labels use the id for regular states and meaningfully named finals. */
	label: Schema.optionalKey(Schema.NonEmptyString),
	kind: Schema.optionalKey(StateMachineStateKindSchema),
	/** The composite state this state belongs to. */
	parent: Schema.optionalKey(Schema.NonEmptyString),
	/** For a composite: entry substate; omitted values use the first listed regular child. */
	initial: Schema.optionalKey(Schema.NonEmptyString),
}).annotate({ identifier: "StateMachineState" });

export interface StateMachineState extends Schema.Schema.Type<typeof StateMachineState> {}

/**
 * A transition, drawn with one compact label `event [guard] / action`. Every
 * part is optional; a transition without any is a completion transition. A
 * transition may leave or enter a composite, and may return to its own state.
 */
export const StateMachineTransition = Schema.Struct({
	id: Schema.NonEmptyString,
	source: Schema.NonEmptyString,
	target: Schema.NonEmptyString,
	event: Schema.optionalKey(Schema.NonEmptyString),
	guard: Schema.optionalKey(Schema.NonEmptyString),
	action: Schema.optionalKey(Schema.NonEmptyString),
}).annotate({ identifier: "StateMachineTransition" });

export interface StateMachineTransition extends Schema.Schema.Type<typeof StateMachineTransition> {}

const StateMachineLayout = Schema.Struct({
	direction: Schema.Literals(STATE_MACHINE_DIRECTIONS),
}).annotate({ identifier: "StateMachineLayout" });

interface StateMachineLayout extends Schema.Schema.Type<typeof StateMachineLayout> {}

/**
 * The canonical state machine: states (some composite), the state the machine
 * starts in, and transitions. Every surface that accepts, generates, renders
 * or evaluates a state machine uses this shape.
 */
export const StateMachineDiagram = Schema.Struct({
	id: Schema.NonEmptyString,
	title: Schema.NonEmptyString,
	type: Schema.Literal(stateMachineDiagramType),
	/** The top-level state the initial pseudostate points to. */
	initial: Schema.NonEmptyString,
	states: Schema.Array(StateMachineState).pipe(Schema.mutable, Schema.check(Schema.isMinLength(1))),
	transitions: Schema.Array(StateMachineTransition).pipe(
		Schema.mutable,
		Schema.withDecodingDefault(Effect.succeed([])),
	),
	/** Omit to let the renderer pick the direction that reads best. */
	layout: Schema.optionalKey(StateMachineLayout),
	style: DiagramStyle.pipe(
		Schema.withDecodingDefault(Effect.succeed({ ...SKETCHI_DIAGRAM_STYLE })),
	),
}).annotate({ identifier: "StateMachineDiagram" });

export interface StateMachineDiagram extends Schema.Schema.Type<typeof StateMachineDiagram> {}

/** Authored State input shares the canonical fields; only machine/transition ids may be omitted. */
export const StateMachineDocument = StateMachineDiagram.mapFields(({ type: _type, ...fields }) => ({
	...fields,
	id: Schema.optionalKey(StateMachineDiagram.fields.id),
	transitions: Schema.Array(
		StateMachineTransition.mapFields((transition) => ({
			...transition,
			id: Schema.optionalKey(transition.id),
		})),
	).pipe(Schema.mutable, Schema.withDecodingDefaultKey(Effect.succeed([]))),
})).annotate({ identifier: "StateMachineDocument" });
export interface StateMachineDocument extends Schema.Schema.Type<typeof StateMachineDocument> {}

/** Normalize authored text once, then materialize composite entries in authored state order. */
export function normalizeStateMachine(spec: StateMachineDocument): StateMachineDiagram {
	const title = cleanToolString(spec.title);
	const optional = (key: string, value: string | undefined) =>
		value && cleanToolString(value) ? { [key]: cleanToolString(value) } : {};
	return resolveStateMachineInitials({
		id: (spec.id && cleanToolString(spec.id)) || slug(title) || "sketchi-state-machine",
		title,
		type: stateMachineDiagramType,
		initial: cleanToolString(spec.initial),
		states: Arr.map(spec.states, (state) => {
			const id = cleanToolString(state.id);
			const label = stateLabel({ ...state, id });
			return {
				id,
				...(label !== undefined ? { label } : {}),
				...(state.kind ? { kind: state.kind } : {}),
				...optional("parent", state.parent),
				...(state.initial !== undefined ? { initial: cleanToolString(state.initial) } : {}),
			};
		}),
		transitions: Arr.map(spec.transitions, (transition, index) => ({
			id:
				(transition.id && cleanToolString(transition.id)) ||
				`transition-${index + 1}-${slug(transition.source)}-${slug(transition.target)}`,
			source: cleanToolString(transition.source),
			target: cleanToolString(transition.target),
			...optional("event", transition.event),
			...optional("guard", transition.guard),
			...optional("action", transition.action),
		})),
		...(spec.layout ? { layout: { direction: spec.layout.direction } } : {}),
		style: { ...SKETCHI_DIAGRAM_STYLE },
	});
}

export const StateMachineValidationIssueCodeSchema = Schema.Literals([
	"state_machine_too_large",
	"invalid_state_id",
	"duplicate_state_id",
	"duplicate_transition_id",
	"missing_state_label",
	"unknown_initial_state",
	"unknown_parent_state",
	"nested_composite",
	"missing_transition_source",
	"missing_transition_target",
	"final_has_outgoing",
	"composite_member_transition",
	"missing_composite_initial",
	"underbranched_choice",
	"unguarded_choice_branch",
	"unreachable_state",
]);

export const StateMachineValidationIssue = Schema.Struct({
	code: StateMachineValidationIssueCodeSchema,
	/** Dotted path into the diagram, for example `states.[1].parent`. */
	path: Schema.NonEmptyString,
	message: Schema.NonEmptyString,
	hint: Schema.NonEmptyString,
}).annotate({ identifier: "StateMachineValidationIssue" });

export interface StateMachineValidationIssue extends Schema.Schema.Type<
	typeof StateMachineValidationIssue
> {}

/** The kind a state draws as; states default to "state". */
export function stateKind(state: Pick<StateMachineState, "kind">): StateMachineStateKind {
	return state.kind ?? "state";
}

/** Generic marker vocabulary, not outcome names. Digits and id formatting carry no meaning. */
const GENERIC_FINAL_WORDS = new Set([
	"end",
	"ended",
	"final",
	"finish",
	"finished",
	"done",
	"stop",
	"stopped",
	"exit",
	"state",
	"node",
]);

/** The displayed label, matching class/ER names without humanizing ids or rewriting explicit labels. */
export function stateLabel(
	state: Pick<StateMachineState, "id" | "label" | "kind">,
): string | undefined {
	if (state.label !== undefined) return state.label;
	const kind = stateKind(state);
	if (kind === "choice") return undefined;
	if (kind === "final") {
		const words = state.id
			.replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")
			.replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2")
			.split(/[_\s\-\p{N}]+/u)
			.filter(Boolean);
		if (words.length > 0 && words.every((word) => GENERIC_FINAL_WORDS.has(word.toLowerCase())))
			return undefined;
	}
	return state.id;
}

/** Explicit entries win; otherwise use the first regular child in authored state order. */
export function stateInitial(
	state: Pick<StateMachineState, "id" | "initial">,
	states: readonly StateMachineState[],
): string | undefined {
	return (
		state.initial ??
		states.find((child) => child.parent === state.id && stateKind(child) === "state")?.id
	);
}

/** Materialize the core entry default without changing authored input or explicit entries. */
function resolveStateMachineInitials<T extends Pick<StateMachineDiagram, "states">>(diagram: T): T {
	return {
		...diagram,
		states: diagram.states.map((state) => {
			const initial = stateInitial(state, diagram.states);
			return state.initial === undefined && initial !== undefined ? { ...state, initial } : state;
		}),
	};
}

export const StateMachineDefaultWarningSchema = Schema.Struct({
	code: Schema.Literal("composite_initial_defaulted"),
	severity: Schema.Literal("warning"),
	path: Schema.NonEmptyString,
	message: Schema.NonEmptyString,
	hint: Schema.NonEmptyString,
});
export type StateMachineDefaultWarning = typeof StateMachineDefaultWarningSchema.Type;

/** Non-blocking defaults, separate from semantic errors so all consumers can expose them. */
export function getStateMachineDefaultWarnings(
	diagram: Pick<StateMachineDiagram, "states">,
	authored: Pick<StateMachineDocument, "states"> = diagram,
): StateMachineDefaultWarning[] {
	return diagram.states.flatMap((state, index) => {
		const initial = stateInitial(state, diagram.states);
		return authored.states[index]?.initial === undefined && initial !== undefined
			? [
					{
						code: "composite_initial_defaulted" as const,
						severity: "warning" as const,
						path: `states.[${index}].initial`,
						message: `Composite "${state.id}" has no initial; defaulted to its first listed regular substate "${initial}".`,
						hint: `Set initial on "${state.id}" explicitly if "${initial}" is not the intended entry.`,
					},
				]
			: [];
	});
}

/** Ids of the composite states: states some other state names as its parent. */
export function compositeStateIds(diagram: Pick<StateMachineDiagram, "states">): Set<string> {
	return new Set(diagram.states.flatMap((state) => (state.parent ? [state.parent] : [])));
}

/** A guard reads in brackets and an action after a slash; authored ones may carry them already. */
function bare(text: string, pattern: RegExp): string {
	return text.replace(pattern, "").trim();
}

/** One compact label for a transition: `event [guard] / action`, each part optional. */
export function stateTransitionLabel(
	transition: Pick<StateMachineTransition, "action" | "event" | "guard">,
): string {
	const guard = transition.guard ? bare(transition.guard, /^\s*\[|\]\s*$/gu) : "";
	const action = transition.action ? bare(transition.action, /^\s*\//u) : "";
	return [transition.event?.trim(), guard && `[${guard}]`, action && `/ ${action}`]
		.filter(Boolean)
		.join(" ");
}

/**
 * States a run can be in: from the initial state, along transitions. Entering a
 * composite enters its initial substate. Being in a substate is being in its
 * composite, which can then take the composite's own transitions, but that
 * never enters the composite's initial substate.
 */
function reachableStates(diagram: StateMachineDiagram): Set<string> {
	const states = new Map(diagram.states.map((state) => [state.id, state]));
	const reached = new Set<string>();
	const entered = new Set<string>();
	const queue: { readonly id: string; readonly entry: boolean }[] = [
		{ id: diagram.initial, entry: true },
	];
	while (queue.length > 0) {
		const { id, entry } = queue.pop()!;
		const state = states.get(id);
		if (!state || (reached.has(id) && (!entry || entered.has(id)))) continue;
		if (entry) {
			entered.add(id);
			if (state.initial) queue.push({ id: state.initial, entry: true });
		}
		if (reached.has(id)) continue;
		reached.add(id);
		if (state.parent) queue.push({ id: state.parent, entry: false });
		for (const transition of diagram.transitions)
			if (transition.source === id) queue.push({ id: transition.target, entry: true });
	}
	return reached;
}

interface StateMachineValidationSheet {
	readonly diagram: StateMachineDiagram;
	readonly states: ReadonlyMap<string, StateMachineState>;
	readonly composites: ReadonlySet<string>;
	readonly issues: StateMachineValidationIssue[];
}

function sizeIssues({ diagram, composites, issues }: StateMachineValidationSheet): void {
	if (diagram.states.length > STATE_MACHINE_MAX_STATES) {
		issues.push({
			code: "state_machine_too_large",
			path: "states",
			message: `State machine has ${diagram.states.length} states; the supported maximum is ${STATE_MACHINE_MAX_STATES}.`,
			hint: "Split the machine into smaller machines or merge minor states.",
		});
	}
	if (diagram.transitions.length > STATE_MACHINE_MAX_TRANSITIONS) {
		issues.push({
			code: "state_machine_too_large",
			path: "transitions",
			message: `State machine has ${diagram.transitions.length} transitions; the supported maximum is ${STATE_MACHINE_MAX_TRANSITIONS}.`,
			hint: "Move transitions every substate shares onto their composite state.",
		});
	}
	if (composites.size > STATE_MACHINE_MAX_COMPOSITES) {
		issues.push({
			code: "state_machine_too_large",
			path: "states",
			message: `State machine has ${composites.size} composite states; the supported maximum is ${STATE_MACHINE_MAX_COMPOSITES}.`,
			hint: "Flatten minor composite states into their parents.",
		});
	}
}

function stateIssues({ diagram, issues }: StateMachineValidationSheet): void {
	const seen = new Set<string>();
	diagram.states.forEach((state, index) => {
		if (state.id.includes(":")) {
			issues.push({
				code: "invalid_state_id",
				path: `states.[${index}].id`,
				message: `State id "${state.id}" contains ":".`,
				hint: "Use letters, digits, hyphens or underscores in state ids.",
			});
		}
		if (seen.has(state.id)) {
			issues.push({
				code: "duplicate_state_id",
				path: `states.[${index}].id`,
				message: `State id "${state.id}" is used more than once.`,
				hint: "Give every state a unique id.",
			});
		}
		seen.add(state.id);
		const label = stateLabel(state);
		if (label !== undefined && !label.trim()) {
			issues.push({
				code: "missing_state_label",
				path: `states.[${index}].label`,
				message: `State "${state.id}" has no label.`,
				hint: "Omit the label to use the default, or provide a non-blank label.",
			});
		}
	});
}

function compositeIssues({
	diagram,
	states,
	composites,
	issues,
}: StateMachineValidationSheet): void {
	diagram.states.forEach((state, index) => {
		if (state.parent !== undefined) {
			const parent = states.get(state.parent);
			if (!parent || stateKind(parent) !== "state") {
				issues.push({
					code: "unknown_parent_state",
					path: `states.[${index}].parent`,
					message: `State "${state.id}" names "${state.parent}" as its parent, which is not a state.`,
					hint: "Set parent to the id of a state (not a final state or choice), or remove it.",
				});
			} else if (parent.parent !== undefined) {
				issues.push({
					code: "nested_composite",
					path: `states.[${index}].parent`,
					message: `State "${state.id}" sits in "${parent.id}", which itself sits in "${parent.parent}".`,
					hint: "Composite states hold states but not other composites; flatten one level.",
				});
			}
		}
		if (composites.has(state.id) && state.initial === undefined) {
			issues.push({
				code: "missing_composite_initial",
				path: `states.[${index}].initial`,
				message: `Composite "${state.id}" has no regular substate to enter.`,
				hint: `Add a regular substate whose parent is "${state.id}", or set initial explicitly to an intended choice substate.`,
			});
		}

		if (state.initial !== undefined) {
			const child = states.get(state.initial);
			if (!child || child.parent !== state.id || stateKind(child) === "final") {
				issues.push({
					code: "unknown_initial_state",
					path: `states.[${index}].initial`,
					message: `Composite "${state.id}" starts in "${state.initial}", which is not one of its substates.`,
					hint: `Set initial to a substate whose parent is "${state.id}", or remove it.`,
				});
			}
		}
	});
}

function initialStateIssues({ diagram, states, issues }: StateMachineValidationSheet): void {
	const initial = states.get(diagram.initial);
	if (!initial || initial.parent !== undefined || stateKind(initial) === "final") {
		issues.push({
			code: "unknown_initial_state",
			path: "initial",
			message: `The machine starts in "${diagram.initial}", which is not a top-level state.`,
			hint: "Set initial to the id of the top-level state the machine starts in.",
		});
	}
}

function transitionIssues({
	diagram,
	states,
	composites,
	issues,
}: StateMachineValidationSheet): void {
	const transitionIds = new Set<string>();
	diagram.transitions.forEach((transition, index) => {
		if (transitionIds.has(transition.id)) {
			issues.push({
				code: "duplicate_transition_id",
				path: `transitions.[${index}].id`,
				message: `Transition id "${transition.id}" is used more than once.`,
				hint: "Give every transition a unique id, or omit ids to generate them.",
			});
		}
		transitionIds.add(transition.id);
		const source = states.get(transition.source);
		const target = states.get(transition.target);
		if (!source) {
			issues.push({
				code: "missing_transition_source",
				path: `transitions.[${index}].source`,
				message: `Transition "${transition.id}" leaves "${transition.source}", which is not a state.`,
				hint: "Set source to the id of a declared state.",
			});
		}
		if (!target) {
			issues.push({
				code: "missing_transition_target",
				path: `transitions.[${index}].target`,
				message: `Transition "${transition.id}" enters "${transition.target}", which is not a state.`,
				hint: "Set target to the id of a declared state.",
			});
		}
		if (source && stateKind(source) === "final") {
			issues.push({
				code: "final_has_outgoing",
				path: `transitions.[${index}].source`,
				message: `Transition "${transition.id}" leaves final state "${source.id}".`,
				hint: "A final state has no outgoing transitions. A state that both ends the machine and continues is a regular state with a transition to a new final state, plus its others.",
			});
		}
		if (
			source &&
			target &&
			((composites.has(source.id) && (target.id === source.id || target.parent === source.id)) ||
				(composites.has(target.id) && source.parent === target.id))
		) {
			issues.push({
				code: "composite_member_transition",
				path: `transitions.[${index}]`,
				message: `Transition "${transition.id}" joins composite "${composites.has(source.id) ? source.id : target.id}" to itself or its own substate.`,
				hint: "Connect substates to each other, or the composite to a state outside it.",
			});
		}
	});
}

function choiceIssues({ diagram, issues }: StateMachineValidationSheet): void {
	diagram.states.forEach((state, index) => {
		if (stateKind(state) !== "choice") return;
		const branches = diagram.transitions.filter((transition) => transition.source === state.id);
		if (branches.length < 2) {
			issues.push({
				code: "underbranched_choice",
				path: `states.[${index}]`,
				message: `Choice "${state.id}" has fewer than two outgoing transitions.`,
				hint: "Give a choice two or more outgoing transitions, each with a guard.",
			});
		}
		const guards = branches.map(
			(transition) => transition.guard?.replace(/^\s*\[|\]\s*$/gu, "").trim() ?? "",
		);
		if (
			guards.some((guard) => guard === "") ||
			guards.filter((guard) => guard.toLowerCase() === "else").length > 1
		)
			issues.push({
				code: "unguarded_choice_branch",
				path: `states.[${index}]`,
				message: `Choice "${state.id}" has a branch without its own guard.`,
				hint: 'Give every branch of a choice a guard; one may be "else".',
			});
	});
}

function reachabilityIssues({ diagram, states, issues }: StateMachineValidationSheet): void {
	if (!states.has(diagram.initial)) return;
	const reached = reachableStates(diagram);
	diagram.states.forEach((state, index) => {
		if (!reached.has(state.id)) {
			issues.push({
				code: "unreachable_state",
				path: `states.[${index}]`,
				message: `State "${state.id}" cannot be reached from the initial state.`,
				hint: "Add a transition into it, or make it its composite's initial substate.",
			});
		}
	});
}

function statesById(states: readonly StateMachineState[]): Map<string, StateMachineState> {
	const byId = new Map<string, StateMachineState>();
	states.forEach((state) => byId.set(state.id, state));
	return byId;
}

function getStateMachineValidationIssues(
	authored: StateMachineDiagram,
): StateMachineValidationIssue[] {
	const diagram = resolveStateMachineInitials(authored);
	const sheet: StateMachineValidationSheet = {
		diagram,
		states: statesById(diagram.states),
		composites: compositeStateIds(diagram),
		issues: [],
	};
	sizeIssues(sheet);
	stateIssues(sheet);
	compositeIssues(sheet);
	initialStateIssues(sheet);
	transitionIssues(sheet);
	choiceIssues(sheet);
	reachabilityIssues(sheet);
	return sheet.issues.slice(0, STATE_MACHINE_MAX_ISSUES);
}

export class StateMachineValidationError extends Schema.TaggedError<
	StateMachineValidationError,
	{ readonly brand: unique symbol }
>()("StateMachineValidationError", {
	message: Schema.String,
	issues: Schema.Array(StateMachineValidationIssue),
}) {
	static fromIssues(issues: readonly StateMachineValidationIssue[]): StateMachineValidationError {
		return StateMachineValidationError.make({
			issues,
			message: Option.match(Arr.head(issues), {
				onNone: () => "State machine failed semantic validation.",
				onSome: (issue) => issue.message,
			}),
		});
	}
}

export function validateStateMachineDiagram(
	diagram: StateMachineDiagram,
): Result.Result<StateMachineDiagram, StateMachineValidationError> {
	const issues = getStateMachineValidationIssues(diagram);
	return issues.length > 0
		? Result.fail(StateMachineValidationError.fromIssues(issues))
		: Result.succeed(resolveStateMachineInitials(diagram));
}

export function parseStateMachineDiagram(
	input: unknown,
): Result.Result<StateMachineDiagram, Schema.SchemaError | StateMachineValidationError> {
	return Result.flatMap(
		Schema.decodeUnknownResult(StateMachineDiagram, { errors: "all" })(input),
		validateStateMachineDiagram,
	);
}

/** An order lifecycle: a guarded payment, a self-loop, a return pair and cancellation. */
export const stateMachineFixture = parseStateMachineDiagram({
	id: "order-lifecycle",
	title: "Order lifecycle",
	type: stateMachineDiagramType,
	initial: "pending",
	states: [
		{ id: "pending", label: "Pending payment" },
		{ id: "paid", label: "Paid" },
		{ id: "shipped", label: "Shipped" },
		{ id: "cancelled", label: "Cancelled" },
		{ id: "done", kind: "final" },
	],
	transitions: [
		{
			id: "pay",
			source: "pending",
			target: "paid",
			event: "pay",
			guard: "card valid",
			action: "charge",
		},
		{ id: "remind", source: "pending", target: "pending", event: "after 24h", action: "email" },
		{ id: "cancel", source: "pending", target: "cancelled", event: "cancel" },
		{ id: "ship", source: "paid", target: "shipped", event: "ship" },
		{ id: "reject", source: "shipped", target: "paid", event: "reject shipment" },
		{ id: "deliver", source: "shipped", target: "done", event: "deliver" },
		{ id: "close", source: "cancelled", target: "done" },
	],
}).pipe(Result.getOrThrow);

/** A media player whose Active composite starts in Playing and stops from either substate. */
export const mediaPlayerStateMachine = parseStateMachineDiagram({
	id: "media-player",
	title: "Media player",
	type: stateMachineDiagramType,
	initial: "stopped",
	states: [
		{ id: "stopped", label: "Stopped" },
		{ id: "active", label: "Active", initial: "playing" },
		{ id: "playing", label: "Playing", parent: "active" },
		{ id: "paused", label: "Paused", parent: "active" },
	],
	transitions: [
		{ id: "play", source: "stopped", target: "active", event: "play" },
		{ id: "pause", source: "playing", target: "paused", event: "pause" },
		{ id: "resume", source: "paused", target: "playing", event: "resume" },
		{ id: "seek", source: "playing", target: "playing", event: "seek", action: "jump" },
		{ id: "stop", source: "active", target: "stopped", event: "stop" },
	],
}).pipe(Result.getOrThrow);

/**
 * A final state with outgoing transitions both ends the machine and continues, so it becomes a
 * regular state with a transition to its own unnamed final state. Ids built only from "end" and
 * digits draw as an anonymous marker, not as a named state. Reads an undecoded diagram or spec, so
 * every surface that accepts a state machine repairs it the same way before validation.
 */
export function splitContinuingFinalStates(input: unknown): unknown {
	if (!Predicate.isObject(input)) return input;
	const { states, transitions } = input;
	if (!Array.isArray(states) || !Array.isArray(transitions)) return input;
	const sources = new Set(
		transitions.map((transition) =>
			Predicate.isObject(transition) ? transition["source"] : undefined,
		),
	);
	const continuing = (state: unknown): state is Record<string, unknown> =>
		Predicate.isObject(state) && state["kind"] === "final" && sources.has(state["id"]);
	if (!states.some(continuing)) return input;
	const unused = (entries: readonly unknown[]) => {
		const used = new Set(
			entries.map((entry) => (Predicate.isObject(entry) ? entry["id"] : undefined)),
		);
		return (base: string) => uniqueId(base, used);
	};
	const stateId = unused(states);
	const transitionId = unused(transitions);
	const added: unknown[] = [];
	const split = states.flatMap((state) => {
		if (!continuing(state)) return [state];
		const { kind: _kind, ...regular } = state;
		const end = stateId("end");
		added.push({
			id: transitionId(`${String(state["id"])}-ends`),
			source: state["id"],
			target: end,
		});
		return [
			regular,
			{
				id: end,
				kind: "final",
				...(state["parent"] === undefined ? {} : { parent: state["parent"] }),
			},
		];
	});
	return { ...input, states: split, transitions: [...transitions, ...added] };
}

/** Counts and domain nouns shown by generation consumers. */
export function counts(diagram: StateMachineDiagram) {
	return {
		nodeCount: diagram.states.length,
		nodeNoun: "states",
		edgeCount: diagram.transitions.length,
		edgeNoun: "transitions",
	};
}
