import { type FamilyBuildOperation } from "@sketchi/diagrams/family-registry";
import "@tanstack/react-start/server-only";

import { type BuildOptions } from "@sketchi/diagrams/build/artifact-delivery";
import { type BuildIssue } from "@sketchi/diagrams/build/build-issue";
import {
	type BuildRejection,
	normalizeIconSlug,
	observeCodeModeBoundary,
} from "@sketchi/diagrams/build";
import { MAX_DIAGRAM_BUILD_ATTEMPTS } from "./agent-limits";
import { placeNodeLogos, type OfferedLogo } from "@sketchi/diagrams/generate/offered-logos";
import { recordMetric } from "@sketchi/observability";
import { Effect, Metric, Ref, Semaphore } from "effect";

/** Studio renders the inline scene and offers the Excalidraw download. */
const STUDIO_ARTIFACT_OPTIONS: NonNullable<BuildOptions> = {
	artifactFormats: ["scene", "excalidraw"],
	inlineArtifacts: ["scene"],
};

const studioBuildRetries = Metric.counter("sketchi_chat_build_retries", {
	description: "Studio chat diagram repair attempts",
	incremental: true,
});

/** The shape every canonical Code Mode build result shares. */
interface StudioBuildResult {
	readonly ok: boolean;
	readonly issues: readonly BuildIssue[];
}

export interface StudioBuildToolExecutor<Result, E = never, R = never> {
	readonly attempts: Effect.Effect<number>;
	readonly execute: (input: unknown) => Effect.Effect<Result, E, R>;
}

type StudioBuildOperation = FamilyBuildOperation;

/**
 * One agent turn's build budget, shared by every Studio build tool: one
 * attempt counter, one accepted artifact, and one build at a time.
 */
export interface StudioBuildTurn {
	readonly maxAttempts: number;
	readonly semaphore: Semaphore.Semaphore;
	readonly state: Ref.Ref<{
		readonly accepted?: {
			readonly operation: StudioBuildOperation;
			readonly result: StudioBuildResult;
			/** The accepted build lists fixes its own tool may make in one more build this turn. */
			readonly open?: boolean;
		};
		readonly attempts: number;
		/** The issues of the turn's last rejected build, which the reply shows when nothing was saved. */
		readonly rejected?: readonly BuildIssue[];
	}>;
}

/** What one turn's builds came to: whether any was saved, and the last rejection. */
export interface StudioTurnOutcome {
	readonly attempts: number;
	readonly saved: boolean;
	readonly rejected: readonly BuildIssue[];
}

export function studioTurnOutcome(turn: StudioBuildTurn): Effect.Effect<StudioTurnOutcome> {
	return Ref.get(turn.state).pipe(
		Effect.map((value) => ({
			attempts: value.attempts,
			saved: value.accepted !== undefined,
			rejected: value.rejected ?? [],
		})),
	);
}

export function makeStudioBuildTurn(
	maxAttempts: number = MAX_DIAGRAM_BUILD_ATTEMPTS,
): Effect.Effect<StudioBuildTurn> {
	return Effect.gen(function* () {
		return {
			maxAttempts,
			semaphore: yield* Semaphore.make(1),
			state: yield* Ref.make<StudioBuildTurn["state"] extends Ref.Ref<infer A> ? A : never>({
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

const turnAlreadyAcceptedIssue: BuildIssue = {
	code: "quality_below_threshold",
	severity: "error",
	stage: "quality",
	ref: { kind: "request", path: "spec" },
	message: "A diagram was already saved for this request.",
	hint: "Do not build another diagram this turn. Describe the saved diagram and offer one refinement.",
};

interface LogoElement {
	/** Studio's models name logos by slug; an icon without one draws nothing here. */
	readonly icon?: { readonly slug?: string | undefined } | undefined;
	readonly id: string;
	readonly label: string;
}

/**
 * Place the user's named logos on the flowchart nodes or sequence participants
 * whose labels name them, and drop logos for technologies the user never
 * named, before the build.
 */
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

/**
 * Per-agent-turn guard around one canonical Code Mode build. Studio owns only
 * the attempt budget, artifact options, and optional input grounding;
 * validation, quality, rendering, exporting, and persistence remain the shared
 * build vertical. Tools that share a turn share its budget: an accepted result
 * is reused by its own tool and ends building for every other tool.
 */
export function makeStudioBuildToolExecutor<
	Input extends object,
	Result extends StudioBuildResult,
	E,
	R,
>(options: {
	/** Canonical preparation and validation, inside the turn's budget and outcome. */
	readonly decode: (input: unknown) => Effect.Effect<Input, BuildRejection<Result>>;
	readonly build: (input: unknown) => Effect.Effect<Result, E, R>;
	/** This tool's rejected result carrying one issue. */
	readonly rejected: (issue: BuildIssue) => Result;
	readonly operation: StudioBuildOperation;
	readonly ground?: (input: Input) => {
		readonly input: Input;
		readonly issues: readonly BuildIssue[];
	};
	/**
	 * An accepted result that misses what the request states (a flowchart checked against the
	 * user's message) leaves the turn open for one more build of this tool, which replaces it
	 * when accepted. Each such result is returned and kept as `open` while that build remains,
	 * and as `closed` once it is spent, the attempt budget is spent, or the rebuild fails.
	 */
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

		const execute = Effect.fn(`playground.chat.${options.operation}.execute`)((input: unknown) =>
			semaphore.withPermit(
				Effect.gen(function* () {
					const current = yield* Ref.get(state);
					// The accepted result has this tool's result type when it is this tool's.
					const own =
						current.accepted?.operation === options.operation
							? (current.accepted.result as Result)
							: undefined;
					if (current.accepted && !(current.accepted.open && own)) {
						return own ?? options.rejected(turnAlreadyAcceptedIssue);
					}
					if (current.attempts >= turn.maxAttempts) {
						return own ?? options.rejected(attemptLimitIssue);
					}

					const attempt = current.attempts + 1;
					if (attempt > 1) {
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

					yield* Ref.update(state, (value) => ({
						...value,
						attempts: value.attempts + 1,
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
					const { reopen } = options;
					if (checked.ok) {
						const misses = reopen?.misses(checked) === true;
						// Only a first acceptance with an attempt left reopens: the rebuild is the last.
						const open = misses && own === undefined && attempt < turn.maxAttempts;
						const result =
							!reopen || !misses ? checked : (open ? reopen.open : reopen.closed)(checked);
						yield* Ref.update(state, (value) => ({
							...value,
							accepted: { operation: options.operation, result, open },
						}));
						return result;
					}
					yield* Ref.update(state, (value) => ({ ...value, rejected: checked.issues }));
					if (own) {
						// A failed rebuild leaves the accepted artifact standing, and the turn closed.
						const closed = reopen && reopen.misses(own) ? reopen.closed(own) : own;
						yield* Ref.update(state, (value) => ({
							...value,
							accepted: { operation: options.operation, result: closed, open: false },
						}));
					}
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
