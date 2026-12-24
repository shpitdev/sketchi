import "@tanstack/react-start/server-only";
import { AnthropicClient, AnthropicLanguageModel } from "@effect/ai-anthropic";
import { Context, Duration, Effect, Layer, Schema, Stream } from "effect";
import { AiError, type LanguageModel } from "effect/ai";
import { HttpClient } from "effect/http";
import { makeGatewayHttpClient, stripAnthropicModelPrefix } from "@sketchi/cloudflare/ai-gateway";
import { MAX_AGENT_OUTPUT_TOKENS } from "./agent-limits";
import { studioAi } from "../../server/ai-env.server";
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
type MessageStreamOptions = Parameters<AnthropicClient.Service["createMessageStream"]>[0];

/**
 * Without this the provider holds a call's input until all of it is written, so the canvas would
 * have no parts to show until the drawing is nearly done. The SDK has no setting for it.
 */
function withEagerToolInput(options: MessageStreamOptions): MessageStreamOptions {
	const { tools } = options.payload;
	if (!tools) return options;
	return {
		...options,
		payload: {
			...options.payload,
			tools: tools.map((tool) =>
				"input_schema" in tool ? { ...tool, eager_input_streaming: true } : tool,
			),
		},
	};
}
const createStudioModel = Effect.fn("playground.ai.model")(function* () {
	const env = yield* StudioBindings;
	const metadata = yield* StudioRequestMetadata;
	const gateway = yield* Effect.try({
		try: () => {
			if (!env.AI) throw new Error("AI binding is not configured.");
			return env.AI.gateway(studioAi.gatewayId);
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
		model: stripAnthropicModelPrefix(studioAi.studioModel),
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
			createMessageStream: (options) =>
				client.createMessageStream(withEagerToolInput(options)).pipe(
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
