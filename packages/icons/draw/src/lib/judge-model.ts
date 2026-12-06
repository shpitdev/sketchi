import { OpenAiClient, OpenAiLanguageModel } from "@effect/ai-openai-compat";
import {
	type CloudflareAiGateway,
	isTransientHttpStatus,
	makeGatewayHttpClient,
} from "@sketchi/cloudflare/ai-gateway";

import { TelemetryCorrelation } from "@sketchi/observability";
import { Array, Clock, Effect, Option, Schema, String, type Schedule } from "effect";
import { type AiError, Prompt } from "effect/ai";
import { HttpClient } from "effect/http";

import { IconModelError } from "./errors";
import { JUDGE_PROMPT } from "./judge";
import type { IconDrawGatewayConfigValue, JudgeCallReply } from "./models";

/** The client never dials this host; the gateway binding takes only the path after it. */
const GEMINI_OPENAI_API_URL = "https://gateway.invalid/v1beta/openai";

/**
 * Gemini counts its thinking only in `total_tokens`, not in `completion_tokens`, which the
 * client reads as output. Everything past the prompt is billed as output.
 */
const decodeGeminiUsage = Schema.decodeUnknownEffect(
	Schema.fromJsonString(
		Schema.Struct({
			usage: Schema.Struct({ prompt_tokens: Schema.Number, total_tokens: Schema.Number }),
		}),
	),
);

/** The reply's shape, constrained by the provider; `decodeJudgeReply` still reads it tolerantly. */
const JUDGE_REPLY_FORMAT = {
	type: "json_schema",
	json_schema: {
		name: "judge_reply",
		strict: true,
		schema: {
			type: "object",
			properties: { logo: { type: "integer" } },
			required: ["logo"],
			additionalProperties: false,
		},
	},
} as const;

/** The judge every draw uses; the icon batch's price table assumes it. */
export const ICON_JUDGE_MODEL = "gemini-3.8-flash";

/** One forced choice over Gemini's OpenAI-compatible chat API, through the gateway's stored Google key. */
export const makeJudgeCall = (options: {
	readonly gateway: CloudflareAiGateway;
	readonly config: IconDrawGatewayConfigValue;
	readonly timeoutMs: number;
	readonly retry: Schedule.Schedule<unknown, IconModelError>;
	readonly maxOutputTokens: number;
}) =>
	Effect.fn("iconDraw.models.judge")(function* (request: {
		readonly sketch: string;
		readonly lineup: readonly string[];
	}) {
		const model = ICON_JUDGE_MODEL;
		const startedAt = yield* Clock.currentTimeMillis;
		const correlation = yield* TelemetryCorrelation;
		const span = yield* Effect.option(Effect.currentSpan);
		const trace = correlation.traceId ?? Option.getOrUndefined(span)?.traceId;
		const image = (data: string) => Prompt.filePart({ mediaType: "image/png", data });
		const prompt = Prompt.make([
			{
				role: "user",
				content: [
					Prompt.textPart({ text: JUDGE_PROMPT }),
					Prompt.textPart({ text: "Sketch:" }),
					image(request.sketch),
					...Array.flatMap(request.lineup, (logo, index) => [
						Prompt.textPart({ text: `Logo ${index + 1}:` }),
						image(logo),
					]),
				],
			},
		]);
		const reply = yield* Effect.suspend(() => {
			// Per attempt/call, so concurrent draws cannot exchange response metadata.
			let status: number | undefined;
			let logId: string | undefined;
			let billedOutputTokens: number | undefined;
			const client = makeGatewayHttpClient({
				gateway: options.gateway,
				provider: "google-ai-studio",
				collectLog: true,
				metadata: {
					sketchiSurface: options.config.surface,
					sketchiOperation: "icon-judge",
					...(trace ? { sketchiTraceId: trace } : {}),
				},
				responseBody: "buffer",
				onResponse: (response) => {
					status = response.status;
					logId = response.headers.get("cf-aig-log-id") ?? undefined;
				},
			}).pipe(
				HttpClient.tap((response) =>
					response.text.pipe(
						Effect.flatMap(decodeGeminiUsage),
						Effect.map(({ usage }) => {
							billedOutputTokens = usage.total_tokens - usage.prompt_tokens;
						}),
						Effect.ignore,
					),
				),
			);
			const run = Effect.gen(function* () {
				const api = yield* OpenAiClient.make({ apiUrl: GEMINI_OPENAI_API_URL }).pipe(
					Effect.provideService(HttpClient.HttpClient, client),
				);
				const languageModel = yield* OpenAiLanguageModel.make({
					model,
					// generateText keeps the reply's text and usage when the pick is unreadable;
					// generateObject would drop both.
					config: {
						max_output_tokens: options.maxOutputTokens,
						reasoning_effort: "low",
						response_format: JUDGE_REPLY_FORMAT,
					},
				}).pipe(Effect.provideService(OpenAiClient.OpenAiClient, api));
				return yield* languageModel.generateText({ prompt });
			});
			return run.pipe(
				Effect.map((response) => ({ response, logId, billedOutputTokens })),
				Effect.catchIf(
					// A successful status whose body is not a chat reply is no verdict, not a failed call.
					(cause: AiError.AiError) =>
						(cause.reason._tag === "InvalidOutputError" ||
							cause.reason._tag === "InvalidResponseError") &&
						status !== undefined &&
						status >= 200 &&
						status < 300,
					() => Effect.succeed({ response: undefined, logId, billedOutputTokens }),
				),
				Effect.mapError((cause: AiError.AiError) =>
					IconModelError.make({
						cause,
						model,
						role: "judge",
						status,
						message:
							status !== undefined && (status < 200 || status >= 300)
								? `The judge model answered HTTP ${status}: ${cause.message}`
								: cause.message,
						retryable:
							status !== undefined && (status < 200 || status >= 300)
								? isTransientHttpStatus(status)
								: cause.reason._tag === "NetworkError",
					}),
				),
			);
		}).pipe(
			Effect.timeoutOrElse({
				duration: options.timeoutMs,
				orElse: () =>
					Effect.fail(
						IconModelError.make({
							cause: new Error("timeout"),
							model,
							role: "judge",
							retryable: false,
							message: `The judge model took longer than ${options.timeoutMs / 1000} s.`,
						}),
					),
			}),
			Effect.retry(options.retry),
		);
		const inputTokens = reply.response?.usage.inputTokens.uncached;
		// Without the provider's total, thinking is unmetered and the call counts as unreported.
		const outputTokens = reply.billedOutputTokens;
		const usage = {
			inputTokens: inputTokens ?? 0,
			outputTokens: outputTokens ?? reply.response?.usage.outputTokens.total ?? 0,
			cacheReadTokens: reply.response?.usage.inputTokens.cacheRead ?? 0,
			cacheWriteTokens: reply.response?.usage.inputTokens.cacheWrite ?? 0,
		};
		yield* Effect.annotateCurrentSpan({
			"gen_ai.request.model": model,
			"gen_ai.usage.input_tokens": usage.inputTokens,
			"gen_ai.usage.output_tokens": usage.outputTokens,
			...(reply.logId ? { gateway_log_id: reply.logId } : {}),
		});
		const finishedAt = yield* Clock.currentTimeMillis;
		return {
			text: String.trim(reply.response?.text ?? ""),
			call: {
				role: "judge",
				model,
				usage,
				ms: finishedAt - startedAt,
				usageReported: inputTokens !== undefined && outputTokens !== undefined,
			},
		} satisfies JudgeCallReply;
	});
