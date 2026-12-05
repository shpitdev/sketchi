import { CloudflareAiGatewayBinding } from "@sketchi/cloudflare/ai-gateway";
import {
	AUTHOR_MAX_TOKENS,
	drawIcon,
	JUDGE_MAX_OUTPUT_TOKENS,
	ICON_DRAW_MAX_ROUNDS,
	iconAuthorFor,
	IconCatalogSvgs,
	IconDrawGatewayConfig,
	IconDrawModelsGateway,
	ICON_NAME_MAX_LENGTH,
	type ModelCall,
	prepareIconInput,
} from "@sketchi/icon-draw";
import { TelemetryCorrelation } from "@sketchi/observability";
import { Clock, DateTime, Effect, Layer, type PlatformError, Result } from "effect";

import { type GatewayAccess, httpGateway, priceLogs, SKETCHI_GATEWAY_ID } from "./gateway";
import { NodeIconImaging } from "./imaging";
import { type BatchAuthor, type StoredAttempt } from "./store";

/** Studio's judge (`DEFAULT_JUDGE_MODEL` in apps/studio/src/features/icons/draw.server.ts). */
export const JUDGE_MODEL = "gemini-3.8-flash";

/** USD per million tokens, to estimate a draw's cost before the gateway's logs price it. */
const PRICES: Readonly<
	Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }>
> = {
	"claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
	"claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
};
/** Gemini 3.8 Flash, as the gateway's logs priced it (cache reads assumed at a tenth). */
const JUDGE_PRICE = { input: 0.825, output: 4.125, cacheRead: 0.0825, cacheWrite: 0 };

function authorPrice(model: string) {
	return (
		Object.entries(PRICES).find(([name]) => model.includes(name))?.[1] ?? PRICES["claude-opus-5-5"]!
	);
}

export function estimateCallCost(call: ModelCall): number {
	const price = call.role === "judge" ? JUDGE_PRICE : authorPrice(call.model);
	return (
		(call.usage.inputTokens * price.input +
			call.usage.outputTokens * price.output +
			call.usage.cacheReadTokens * price.cacheRead +
			call.usage.cacheWriteTokens * price.cacheWrite) /
		1_000_000
	);
}

/** The author's fixed instructions and example recipes, rounded up (about 4,200 tokens measured). */
const AUTHOR_FIXED_INPUT_TOKENS = 6_000;
/** Any image the author or judge sees, rounded up: the largest, a round sheet, is about 240. */
const IMAGE_INPUT_TOKENS = 1_600;
/** A turn's request or review text. */
const TURN_TEXT_TOKENS = 1_000;
export const REVIEW_NOTE_MAX_BYTES = 1_024;
/** The note's fixed prompt prefix and delimiter, added alongside its UTF-8 bytes. */
const REVIEW_NOTE_PREFIX_TOKENS = 64;

export function reviewNoteFits(note: string): boolean {
	return Buffer.byteLength(note, "utf8") <= REVIEW_NOTE_MAX_BYTES;
}
/** The judge's calls per draw (one revision is judged again) and the images it sees; it replies within its output limit. */
const JUDGE_CALLS = 2;
const JUDGE_IMAGES = 6;

/**
 * The most one draw can cost with this author: every author call the engine
 * allows, each reading the instructions, every image so far and every earlier
 * reply at full length, all billed as cache writes, and each replying at its
 * output limit; then both judge calls. Measured draws cost a twentieth of it.
 * The batch does not replay model requests. An author chosen from the source
 * is not known until the draw reads it, so it counts at the dearer model.
 */
export function attemptCeilingUsd(author: BatchAuthor, note?: string): number {
	if (author === "source") {
		return Math.max(
			attemptCeilingUsd("anthropic/claude-sonnet-5-5", note),
			attemptCeilingUsd("anthropic/claude-opus-5-5", note),
		);
	}
	const price = authorPrice(author);
	// Budget one token per UTF-8 byte. The note stays in the prompt on every author round.
	const noteTokens = note ? REVIEW_NOTE_PREFIX_TOKENS + Buffer.byteLength(note, "utf8") : 0;
	let authorUsd = 0;
	for (let call = 0; call < ICON_DRAW_MAX_ROUNDS; call += 1) {
		const input =
			AUTHOR_FIXED_INPUT_TOKENS +
			(1 + 2 * call) * IMAGE_INPUT_TOKENS +
			call * AUTHOR_MAX_TOKENS +
			TURN_TEXT_TOKENS +
			noteTokens;
		authorUsd += input * price.cacheWrite + AUTHOR_MAX_TOKENS * price.output;
	}
	const judgeUsd =
		JUDGE_CALLS *
		((JUDGE_IMAGES * IMAGE_INPUT_TOKENS + TURN_TEXT_TOKENS) * JUDGE_PRICE.input +
			JUDGE_MAX_OUTPUT_TOKENS * JUDGE_PRICE.output);
	return (authorUsd + judgeUsd) / 1_000_000;
}

/** A finished attempt, with the previews the ledger keeps as PNG files. */
export interface MarkAttempt extends StoredAttempt {
	readonly previews?: { readonly png28: string; readonly png112: string };
}

/**
 * A product name the draw input accepts. A few vendor names run past its
 * limit ("Amazon OpenSearch Service Cluster Administrator Node"): the vendor
 * prefix goes first, then whole words from the end.
 */
export function drawName(name: string): string {
	if (name.length <= ICON_NAME_MAX_LENGTH) return name;
	const words = name.replace(/^(?:Amazon|AWS) /u, "").split(" ");
	while (words.join(" ").length > ICON_NAME_MAX_LENGTH && words.length > 1) words.pop();
	return words.join(" ").slice(0, ICON_NAME_MAX_LENGTH);
}

export interface DrawMarkRequest {
	readonly slug: string;
	readonly name: string;
	readonly author: BatchAuthor;
	/** Tags the attempt's gateway calls, so its logs can be found together. */
	readonly traceId: string;
	readonly loadCatalogSvg: (
		slug: string,
	) => Effect.Effect<string | undefined, PlatformError.PlatformError>;
	readonly budgetMs?: number;
	/** A reviewer's note on what an earlier drawing lost. */
	readonly note?: string;
}

/** One draw through the service's engine, with its spend read back from the gateway. Never fails. */
export const drawMark = Effect.fn("sketchi.iconBatch.drawMark")(function* (
	access: GatewayAccess,
	request: DrawMarkRequest,
) {
	const logIds: string[] = [];
	let posts = 0;
	const startedAt = DateTime.formatIso(yield* DateTime.now);
	const started = yield* Clock.currentTimeMillis;
	const layer = Layer.mergeAll(
		NodeIconImaging,
		Layer.succeed(IconCatalogSvgs, {
			load: (slug: string) =>
				request.loadCatalogSvg(slug).pipe(Effect.orElseSucceed(() => undefined)),
		}),
		IconDrawModelsGateway.pipe(
			Layer.provide(
				Layer.mergeAll(
					Layer.succeed(
						CloudflareAiGatewayBinding,
						httpGateway(access, {
							onDispatch: () => {
								posts += 1;
							},
							onLog: (logId) => logIds.push(logId),
						}),
					),
					Layer.succeed(IconDrawGatewayConfig, {
						gatewayId: SKETCHI_GATEWAY_ID,
						collectLog: true,
						surface: "icon-batch",
						judgeModel: JUDGE_MODEL,
						authorEffort: "low",
						retryModelPosts: false,
					}),
				),
			),
		),
	);
	const defect = (message: string) => ({ _tag: "Defect", message }) as const;
	let author = request.author === "source" ? undefined : request.author;
	const outcome = yield* Effect.gen(function* () {
		if (request.note !== undefined && !reviewNoteFits(request.note)) {
			return yield* Effect.fail(
				defect(`Reviewer note must be at most ${REVIEW_NOTE_MAX_BYTES} UTF-8 bytes.`),
			);
		}
		const svg = yield* request.loadCatalogSvg(request.slug).pipe(Effect.orDie);
		if (svg === undefined) return yield* Effect.fail(defect(`${request.slug} has no source SVG.`));
		const input = yield* prepareIconInput({ name: drawName(request.name), svg });
		author ??= iconAuthorFor(input.source);
		return yield* drawIcon(input, {
			authorModel: author,
			...(request.budgetMs === undefined ? {} : { budgetMs: request.budgetMs }),
			...(request.note ? { note: request.note } : {}),
		});
	}).pipe(
		// @effect-diagnostics-next-line strictEffectProvide:off -- One draw composes its own gateway, catalog and imaging layers.
		Effect.provide(layer),
		Effect.provideService(TelemetryCorrelation, { traceId: request.traceId }),
		Effect.catchDefect((cause) =>
			Effect.fail(defect(cause instanceof Error ? cause.message : String(cause))),
		),
		Effect.result,
	);
	// A subset of the dispatched POSTs can never establish the full charge.
	const costUsd = posts === logIds.length ? yield* priceLogs(access, logIds) : undefined;
	const ceiling = attemptCeilingUsd(author ?? request.author, request.note);
	const ms = (yield* Clock.currentTimeMillis) - started;
	if (Result.isFailure(outcome)) {
		const error = outcome.failure;
		return {
			...(author === undefined ? {} : { author }),
			startedAt,
			outcome: "failed",
			error: { tag: error._tag, message: error.message },
			calls: posts,
			inputTokens: 0,
			outputTokens: 0,
			cacheReadTokens: 0,
			cacheWriteTokens: 0,
			ms,
			...(costUsd === undefined ? {} : { costUsd }),
			// A failed draw reports no usage: until its logs are priced, count the most it could cost.
			estimatedCostUsd: costUsd ?? (posts === 0 ? 0 : ceiling),
			logIds,
		} satisfies MarkAttempt;
	}
	const result = outcome.success;
	return {
		...(author === undefined ? {} : { author }),
		startedAt,
		outcome: "drawn",
		recipe: result.recipe,
		judge: result.judge,
		rounds: result.author.rounds,
		accepted: result.author.accepted,
		turns: result.author.turns,
		calls: result.usage.calls,
		inputTokens: result.usage.inputTokens,
		outputTokens: result.usage.outputTokens,
		cacheReadTokens: result.usage.cacheReadTokens,
		cacheWriteTokens: result.usage.cacheWriteTokens,
		ms: result.usage.ms,
		...(costUsd === undefined ? {} : { costUsd }),
		// The engine can return a recipe even when a judge or timed-out revision didn't report usage.
		estimatedCostUsd:
			posts !== result.usage.byCall.length || !result.usageReported
				? ceiling
				: result.usage.byCall.reduce((sum, call) => sum + estimateCallCost(call), 0),
		logIds,
		previews: result.previews,
	} satisfies MarkAttempt;
});
