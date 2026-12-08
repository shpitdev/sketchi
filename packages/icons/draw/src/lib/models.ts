import { CloudflareAiGatewayBinding } from "@sketchi/cloudflare/ai-gateway";

import { Array, Context, Effect, Layer, Option, Schedule, String } from "effect";

import { makeAuthorCall } from "./author-model";
import type { Prompt } from "effect/ai";
import { IconModelError } from "./errors";
import type { ModelCall } from "../contract";
import { type IconSource, svgCurveSegments } from "./input";
import { ICON_JUDGE_MODEL, makeJudgeCall } from "./judge-model";

export const ICON_AUTHOR_MODELS = [
	"anthropic/claude-sonnet-5-5",
	"anthropic/claude-opus-5-5",
] as const;
export type IconAuthorModel = (typeof ICON_AUTHOR_MODELS)[number];

/**
 * On marks with at least this many curve segments (animals, faces, detailed emblems) Opus draws
 * a closer likeness than Sonnet for about the same cost, finishing in fewer rounds; on geometric
 * marks the two draw alike and Sonnet costs less.
 */
export const DETAILED_MARK_CURVES = 40;

export function iconAuthorFor(source: IconSource): IconAuthorModel {
	return source.kind === "raster" || svgCurveSegments(source.svg) >= DETAILED_MARK_CURVES
		? "anthropic/claude-opus-5-5"
		: "anthropic/claude-sonnet-5-5";
}

export function iconAuthorModel(model: string): IconAuthorModel | undefined {
	const prefixed = String.startsWith("anthropic/")(model) ? model : `anthropic/${model}`;
	return Option.getOrUndefined(
		Array.findFirst(ICON_AUTHOR_MODELS, (candidate) => candidate === prefixed),
	);
}

export interface AccountedModelCall extends ModelCall {
	/** Zero-filled totals are not a price estimate. */
	readonly usageReported: boolean;
}

export interface AuthorCallReply {
	readonly content: Prompt.Prompt;
	readonly text: string;
	readonly call: AccountedModelCall;
}

export interface JudgeCallReply {
	readonly text: string;
	readonly call: AccountedModelCall;
}

export class IconDrawModels extends Context.Service<
	IconDrawModels,
	{
		readonly author: (request: {
			readonly model: IconAuthorModel;
			readonly messages: Prompt.Prompt;
		}) => Effect.Effect<AuthorCallReply, IconModelError>;
		readonly judge: (request: {
			readonly sketch: string;
			readonly lineup: readonly string[];
		}) => Effect.Effect<JudgeCallReply, IconModelError>;
		readonly judgeModel: string;
	}
>()("@sketchi/icon-draw/IconDrawModels") {}

export interface IconDrawGatewayConfigValue {
	readonly gatewayId: string;
	readonly surface: string;
	readonly retryModelPosts?: false;
}

export class IconDrawGatewayConfig extends Context.Service<
	IconDrawGatewayConfig,
	IconDrawGatewayConfigValue
>()("@sketchi/icon-draw/IconDrawGatewayConfig") {}

/** With the round limit, this bounds a draw's cost. */
export const AUTHOR_MAX_TOKENS = 8_192;
const AUTHOR_TIMEOUT_MS = 75_000;
const JUDGE_TIMEOUT_MS = 30_000;
/** Reasoning counts against this cap; a reply needs a few hundred. */
export const JUDGE_MAX_OUTPUT_TOKENS = 1_024;

const transientRetry = Schedule.exponential(500, 2).pipe(
	Schedule.upTo({ times: 2 }),
	Schedule.setInputType<IconModelError>(),
	Schedule.while(({ input }) => input.retryable),
);

export const IconDrawModelsGateway = Layer.effect(IconDrawModels)(
	Effect.gen(function* () {
		const binding = yield* CloudflareAiGatewayBinding;
		const config = yield* IconDrawGatewayConfig;
		const gateway = binding.gateway(config.gatewayId);
		const retry = config.retryModelPosts === false ? Schedule.recurs(0) : transientRetry;

		const author = makeAuthorCall({
			gateway,
			config,
			timeoutMs: AUTHOR_TIMEOUT_MS,
			retry,
			maxTokens: AUTHOR_MAX_TOKENS,
		});

		const judge = makeJudgeCall({
			gateway,
			config,
			timeoutMs: JUDGE_TIMEOUT_MS,
			retry,
			maxOutputTokens: JUDGE_MAX_OUTPUT_TOKENS,
		});

		return IconDrawModels.of({
			author,
			judge,
			judgeModel: ICON_JUDGE_MODEL,
		});
	}),
);
