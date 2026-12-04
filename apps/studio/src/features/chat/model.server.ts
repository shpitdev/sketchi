import "@tanstack/react-start/server-only";
import { AnthropicClient, AnthropicLanguageModel } from "@effect/ai-anthropic";
import { Context, Duration, Effect, Layer, Schema, Stream } from "effect";
import { AiError, type LanguageModel } from "effect/ai";
import { HttpClient } from "effect/http";
import { makeGatewayHttpClient, stripAnthropicModelPrefix } from "@sketchi/cloudflare/ai-gateway";
import { MAX_AGENT_OUTPUT_TOKENS } from "@sketchi/diagrams/build/policy";
import { aiEnvironment } from "../../server/ai-env.server";
import { StudioBindings, StudioRequestMetadata } from "../../server/context.server";
import { preserveOutputLimit } from "./response-stream.server";

export class StudioAiModelError extends Schema.TaggedError<
	StudioAiModelError,
	{ readonly brand: unique symbol }
>()("StudioAiModelError", {
	cause: Schema.Defect(),
	message: Schema.String,
}) {}
export class StudioAiModel extends Context.Service<
	StudioAiModel,
	{
		readonly model: Effect.Effect<
			LanguageModel.LanguageModel,
			StudioAiModelError,
			StudioBindings | StudioRequestMetadata
		>;
	}
>()("@sketchi/studio/StudioAiModel") {}

/**
 * A healthy response (thinking off) streams events every few seconds, so this
 * long without one means the provider stalled. Tools run outside this window.
 */
export const STUDIO_MODEL_IDLE_TIMEOUT = Duration.seconds(60);
const stalled = () =>
	AiError.make({
		module: "StudioModel",
		method: "createMessageStream",
		reason: new AiError.InternalProviderError({
			description: `No model output for ${Duration.format(STUDIO_MODEL_IDLE_TIMEOUT)}.`,
		}),
	});
const createStudioModel = Effect.fn("playground.ai.model")(function* () {
	const env = yield* StudioBindings;
	const metadata = yield* StudioRequestMetadata;
	const config = aiEnvironment(env);
	const gateway = yield* Effect.try({
		try: () => {
			// Studio chat runs on Claude through the gateway's stored Anthropic key only.
			if (!config.studioModel.startsWith("anthropic/"))
				throw new Error(`Studio chat needs an anthropic/ model, not ${config.studioModel}.`);
			if (!env.AI) throw new Error("AI binding is not configured.");
			return env.AI.gateway(config.gatewayId);
		},
		catch: (cause) =>
			new StudioAiModelError({ cause, message: "Studio AI model configuration failed." }),
	});
	const transport = makeGatewayHttpClient({
		gateway,
		provider: "anthropic",
		// The gateway transport sends only these headers, not the provider client's.
		headers: { "anthropic-version": "2023-06-01" },
		collectLog: true,
		metadata: { sketchiSurface: "studio-agent", sketchiTraceId: metadata.traceId },
		responseBody: "stream",
	});
	const client = yield* AnthropicClient.make({ apiUrl: "https://sketchi-gateway.invalid" }).pipe(
		Effect.provideService(HttpClient.HttpClient, transport),
	);
	return yield* AnthropicLanguageModel.make({
		model: stripAnthropicModelPrefix(config.studioModel),
		config: {
			// Haiku 5.5 rejects temperature, so Studio leaves sampling at the model's default.
			thinking: { type: "disabled" },
			disableParallelToolCalls: true,
			// Tools carry Studio's canonical JSON Schema as written; strict mode would rewrite it.
			strictJsonSchema: false,
			max_tokens: MAX_AGENT_OUTPUT_TOKENS,
			// Caches each step's whole prompt, so a tool round reads the previous step's prefix.
			cache_control: { type: "ephemeral" },
		},
	}).pipe(
		Effect.provideService(AnthropicClient.AnthropicClient, {
			...client,
			// The idle bound covers the wait for headers and then each gap between events.
			createMessageStream: (options) =>
				client.createMessageStream(options).pipe(
					Effect.timeoutOrElse({
						duration: STUDIO_MODEL_IDLE_TIMEOUT,
						orElse: () => Effect.fail(stalled()),
					}),
					Effect.map(
						([response, stream]) =>
							[
								response,
								preserveOutputLimit(
									stream.pipe(
										Stream.timeoutOrElse({
											duration: STUDIO_MODEL_IDLE_TIMEOUT,
											orElse: () => Stream.fail(stalled()),
										}),
									),
								),
							] as const,
					),
				),
		}),
	);
});
export const StudioAiModelLive = Layer.succeed(StudioAiModel, {
	model: createStudioModel(),
});
