import { type FamilyBuildOperation } from "@sketchi/diagrams/family-registry";
import "@tanstack/react-start/server-only";

import { type BuildOptions } from "@sketchi/diagrams/build/artifact-delivery";
import { type BuildIssue } from "@sketchi/diagrams/build/build-issue";
import {
	NO_EXIT_ISSUE,
	type RequestedWorkflow,
	SUBSTITUTE_ISSUE,
} from "@sketchi/diagrams/families/flowchart/coverage/requested-workflow";
import {
	type BuildRejection,
	normalizeIconSlug,
	observeCodeModeBoundary,
} from "@sketchi/diagrams/build";
import { MAX_DIAGRAM_BUILD_ATTEMPTS } from "./agent-limits";
import { placeNodeLogos, type OfferedLogo } from "@sketchi/diagram-generation/offered-logos";
import { recordMetric } from "@sketchi/observability";
import { Effect, Metric, Predicate, Ref, Semaphore } from "effect";

const STUDIO_ARTIFACT_OPTIONS: NonNullable<BuildOptions> = {
	artifactFormats: ["scene", "excalidraw"],
	inlineArtifacts: ["scene"],
};

const studioBuildRetries = Metric.counter("sketchi_chat_build_retries", {
	description: "Studio chat diagram repair attempts",
	incremental: true,
});

interface StudioBuildResult {
	readonly ok: boolean;
	readonly normalizedSpec?: unknown;
	readonly issues: readonly BuildIssue[];
}

export interface StudioBuildToolExecutor<Result, E = never, R = never> {
	readonly attempts: Effect.Effect<number>;
	readonly execute: (input: unknown) => Effect.Effect<Result, E, R>;
}

type StudioBuildOperation = FamilyBuildOperation;

interface AcceptedBuild {
	readonly operation: StudioBuildOperation;
	readonly result: StudioBuildResult;
	/** Tells the diagrams of one turn apart: a build of the same kind and title is the same one. */
	readonly title: string | undefined;
	/** Asks for one more build of this diagram. */
	readonly open: boolean;
}

export interface StudioBuildTurn {
	readonly maxAttempts: number;
	readonly requested: RequestedWorkflow | undefined;
	readonly semaphore: Semaphore.Semaphore;
	readonly state: Ref.Ref<{
		/** The diagrams this turn has saved, the latest build last. */
		readonly accepted: readonly AcceptedBuild[];
		readonly attempts: number;
		readonly attempted?: StudioBuildOperation;
		/** Why the latest attempt was refused. */
		readonly rejected?: readonly BuildIssue[] | undefined;
		readonly trapped?: boolean;
	}>;
}

export interface StudioTurnOutcome {
	readonly attempts: number;
	/** The operation of the latest attempt. */
	readonly attempted?: StudioBuildOperation;
	readonly saved: boolean;
	readonly rejected: readonly BuildIssue[];
	readonly accepted?: { readonly operation: StudioBuildOperation; readonly result: object };
	/** What replaces the model's text around an ER build. Only an accepted one has its own reply. */
	readonly drawn?:
		| {
				readonly preamble: (text: string) => string;
				readonly reply?: (text: string) => string;
		  }
		| undefined;
}

export function studioTurnOutcome(turn: StudioBuildTurn): Effect.Effect<StudioTurnOutcome> {
	return Ref.get(turn.state).pipe(
		Effect.map(({ accepted, attempted, attempts, rejected }) => {
			const latest = accepted.at(-1);
			return {
				attempts,
				saved: latest !== undefined,
				rejected: rejected ?? [],
				...(attempted ? { attempted } : {}),
				...(latest ? { accepted: latest } : {}),
			};
		}),
	);
}

export function makeStudioBuildTurn(requested?: RequestedWorkflow): Effect.Effect<StudioBuildTurn> {
	return Effect.gen(function* () {
		return {
			maxAttempts: MAX_DIAGRAM_BUILD_ATTEMPTS,
			requested,
			semaphore: yield* Semaphore.make(1),
			state: yield* Ref.make<StudioBuildTurn["state"] extends Ref.Ref<infer A> ? A : never>({
				accepted: [],
				attempts: 0,
			}),
		};
	});
}

export const attemptLimitIssue: BuildIssue = {
	code: "quality_below_threshold",
	severity: "error",
	stage: "quality",
	ref: { kind: "request", path: "spec" },
	message: "The diagram still needs changes before it can be shared.",
	hint: "Explain that the draft needs another pass and invite the user to simplify or clarify the request.",
};

const furtherDiagramIssue: BuildIssue = {
	code: "quality_below_threshold",
	severity: "error",
	stage: "quality",
	ref: { kind: "request", path: "spec" },
	message: "This diagram was not drawn: no build is left this turn.",
	hint: "The diagrams accepted before it are saved. Tell the user that this one is not drawn, and that they can ask for it next.",
};

const editNotAppliedIssue: BuildIssue = {
	code: "quality_below_threshold",
	severity: "error",
	stage: "quality",
	ref: { kind: "request", path: "edits" },
	message: "This edit was not applied: no build is left this turn.",
	hint: "Earlier edits are saved. Tell the user which change is still missing.",
};

function workflowRefusal(
	requested: RequestedWorkflow | undefined,
	operation: StudioBuildOperation,
	trapped: boolean,
): BuildIssue | undefined {
	const flowchart = operation === "buildFlowchart";
	if (!requested || !(requested.noExit || (trapped && !flowchart))) return undefined;
	const { code, message, hint } = requested.noExit ? NO_EXIT_ISSUE : SUBSTITUTE_ISSUE;
	return {
		code: flowchart ? code : "quality_below_threshold",
		severity: "error",
		stage: flowchart ? "flowchart" : "quality",
		ref: { kind: "diagram" },
		message,
		hint,
	};
}

interface LogoElement {
	readonly icon?: { readonly slug?: string | undefined } | undefined;
	readonly id: string;
	readonly label: string;
}

export function groundOfferedLogos<Element extends LogoElement>(
	elements: readonly Element[],
	logos: readonly OfferedLogo[],
	owner: { readonly noun: "node" | "participant"; readonly path: "nodes" | "participants" },
): {
	readonly changed: boolean;
	readonly elements: Element[];
	readonly issues: BuildIssue[];
} {
	const offered = new Set(logos.map((logo) => logo.slug));
	const issues: BuildIssue[] = elements.flatMap((element) =>
		element.icon && !offered.has(normalizeIconSlug(element.icon.slug ?? ""))
			? [
					{
						code: "unknown_icon" as const,
						severity: "warning" as const,
						stage: "input" as const,
						ref: {
							kind: "node" as const,
							id: element.id,
							path: `${owner.path}.icon.slug`,
						},
						message: `Icon "${element.icon.slug ?? "drawn"}" on ${owner.noun} "${element.id}" is not a technology the user named; the ${owner.noun} renders without a logo.`,
						hint: "Only use logos from the NODE LOGOS list.",
					},
				]
			: [],
	);
	const placement = placeNodeLogos(
		elements.map((element) => {
			const slug = element.icon?.slug;
			if (slug) return { ...element, icon: { slug: normalizeIconSlug(slug) } };
			const { icon: _icon, ...rest } = element;
			return rest;
		}),
		logos,
		owner.noun,
	);
	return {
		changed: placement.diagnostics.length > 0 || issues.length > 0,
		elements: placement.nodes as unknown as Element[],
		issues,
	};
}

function titleOf(spec: unknown): string | undefined {
	const title = Predicate.isObject(spec) ? spec["title"] : undefined;
	return typeof title === "string" ? title.trim().toLowerCase() : undefined;
}

export function makeStudioBuildToolExecutor<
	Input extends object,
	Result extends StudioBuildResult,
	E,
	R,
>(options: {
	readonly decode: (input: unknown) => Effect.Effect<Input, BuildRejection<Result>>;
	readonly build: (input: unknown) => Effect.Effect<Result, E, R>;
	readonly rejected: (issue: BuildIssue) => Result;
	readonly operation: StudioBuildOperation;
	/** Each call changes what this turn saved, so a call after an accepted one is new work. */
	readonly editsSaved?: boolean;
	readonly ground?: (input: Input) => {
		readonly input: Input;
		readonly issues: readonly BuildIssue[];
	};
	readonly reopen?: {
		readonly misses: (result: Result) => boolean;
		readonly open: (result: Result) => Result;
		readonly closed: (result: Result) => Result;
	};
	readonly turn?: StudioBuildTurn;
}): Effect.Effect<StudioBuildToolExecutor<Result, E, R>> {
	return Effect.gen(function* () {
		const turn = options.turn ?? (yield* makeStudioBuildTurn());
		const { semaphore, state } = turn;
		const { reopen } = options;
		const withoutRebuild = (result: Result) =>
			reopen?.misses(result) ? reopen.closed(result) : result;

		const execute = Effect.fn(`playground.chat.${options.operation}.execute`)((input: unknown) =>
			semaphore.withPermit(
				Effect.gen(function* () {
					const current = yield* Ref.get(state);
					const title = titleOf(Predicate.isObject(input) ? input["spec"] : undefined);
					const saved = current.accepted.findLast(
						(build) =>
							build.operation === options.operation &&
							(options.editsSaved === true || (title !== undefined && build.title === title)),
					);
					// A saved result has this tool's result type when it is this tool's.
					const own = saved?.result as Result | undefined;
					if (own && !options.editsSaved && !saved?.open) return own;
					if (current.attempts >= turn.maxAttempts) {
						if (own)
							return options.editsSaved
								? options.rejected(editNotAppliedIssue)
								: withoutRebuild(own);
						return options.rejected(
							current.accepted.length > 0 ? furtherDiagramIssue : attemptLimitIssue,
						);
					}

					const attempt = current.attempts + 1;
					if (own ? saved?.open : current.rejected) {
						yield* recordMetric(studioBuildRetries, 1, {
							operation: options.operation,
							retryKind: "repair",
							surface: "chat",
						});
						yield* Effect.logInfo("Retrying Studio diagram repair", {
							attempt,
							operation: options.operation,
							retry_kind: "repair",
							surface: "chat",
						});
					}

					const save = (result: Result, open: boolean) =>
						Ref.update(state, (value) => ({
							...value,
							rejected: undefined,
							accepted: [
								...value.accepted.filter((build) => build !== saved),
								{
									operation: options.operation,
									result,
									open,
									title: titleOf(result.normalizedSpec) ?? title,
								},
							],
						}));
					yield* Ref.update(state, (value) => ({
						...value,
						attempts: value.attempts + 1,
						attempted: options.operation,
					}));
					const checked = yield* observeCodeModeBoundary(
						options.operation,
						input,
						options.decode(input).pipe(Effect.map((prepared) => ({ ok: true, prepared }))),
						{ recordSuccess: false },
					).pipe(
						Effect.matchEffect({
							onFailure: (error) => Effect.succeed(error.toResult()),
							onSuccess: ({ prepared }) =>
								Effect.gen(function* () {
									const refused = workflowRefusal(
										turn.requested,
										options.operation,
										current.trapped === true,
									);
									if (refused) return options.rejected(refused);
									const grounded = options.ground?.(prepared) ?? { input: prepared, issues: [] };
									const built = yield* options.build({
										...grounded.input,
										options: STUDIO_ARTIFACT_OPTIONS,
									});
									return grounded.issues.length > 0
										? { ...built, issues: [...grounded.issues, ...built.issues] }
										: built;
								}),
						}),
					);
					if (checked.ok) {
						const misses = reopen?.misses(checked) === true;
						// Only a first acceptance with an attempt left reopens: the rebuild is the last.
						const open = misses && own === undefined && attempt < turn.maxAttempts;
						const result =
							!reopen || !misses ? checked : (open ? reopen.open : reopen.closed)(checked);
						yield* save(result, open);
						return result;
					}
					// A failed rebuild leaves the accepted artifact standing, and closed.
					if (own) yield* save(withoutRebuild(own), false);
					yield* Ref.update(state, (value) => ({
						...value,
						rejected: checked.issues,
						trapped:
							value.trapped === true ||
							checked.issues.some((issue) => issue.code === NO_EXIT_ISSUE.code),
					}));
					return checked;
				}),
			),
		);

		return {
			attempts: Ref.get(state).pipe(Effect.map((value) => value.attempts)),
			execute,
		};
	});
}
