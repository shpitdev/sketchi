import "@tanstack/react-start/server-only";

import {
	CloudflareAiGatewayBinding,
	type CloudflareAiGatewayProvider,
} from "@sketchi/cloudflare/ai-gateway";
import {
	CloudflareGatewayChatClientLive,
	CloudflareGatewayChatConfig,
	gatewayChatRouteForModel,
	type GatewayChatRoute,
} from "@sketchi/diagram-generation/cloudflare-gateway-chat";
import { DiagramGenerationClient } from "@sketchi/diagram-generation/model-client";
import { DiagramGenerationPolicyLive } from "@sketchi/diagram-generation/generation-budget";
import {
	DiagramGenerationConfigurationError,
	type DiagramGenerationError,
} from "@sketchi/diagram-generation/generation-errors";
import { type DiagramGenerationCandidate } from "@sketchi/diagram-generation/generation-request";
import { type DiagramGenerationType } from "@sketchi/diagram-generation/answer-envelope";
import { isLegacyCliDefaultModel, type SupportedGenerationModel } from "./supported-models";
import { asksForStyling } from "@sketchi/diagram-generation/requested-styles";
import { workersAiFamilyNarrowingLayer } from "@sketchi/diagram-generation/family-narrowing";
import { type WorkersAiRunner } from "@sketchi/cloudflare/jev-workers-ai";
import { Context, Effect, Layer } from "effect";

import { studioAi } from "../../server/ai-env.server";
import { logosNamedIn } from "../build/icon-catalog.server";
import { StudioBindings } from "../../server/context.server";

interface GenerateDiagramServiceInput {
	readonly base?: Readonly<Record<string, unknown>>;
	readonly model?: SupportedGenerationModel;
	readonly prompt: string;
	readonly type?: DiagramGenerationType;
}

export interface StudioGenerationShape {
	readonly generate: (
		input: GenerateDiagramServiceInput,
	) => Effect.Effect<DiagramGenerationCandidate, DiagramGenerationError, StudioBindings>;
}

export class StudioGeneration extends Context.Service<StudioGeneration, StudioGenerationShape>()(
	"@sketchi/studio/StudioGeneration",
) {}

export const StudioGenerationLive = Layer.effect(
	StudioGeneration,
	Effect.gen(function* () {
		const scope = yield* Effect.scope;
		const clients = new WeakMap<
			CloudflareAiGatewayProvider,
			Map<string, Effect.Effect<Context.Service.Shape<typeof DiagramGenerationClient>>>
		>();

		// Bindings may differ in local/test hosts. Each binding/configuration is
		// initialized once and owned by the host scope, not by a request scope.
		const clientForBindings = Effect.fn("playground.generation.clientForBindings")(function* (
			ai: CloudflareAiGatewayProvider & Partial<WorkersAiRunner>,
			gatewayId: string,
			route: GatewayChatRoute,
		) {
			let byGateway = clients.get(ai);
			if (!byGateway) {
				byGateway = new Map();
				clients.set(ai, byGateway);
			}
			const clientKey = `${gatewayId}:${route.provider}`;
			let client = byGateway.get(clientKey);
			if (!client) {
				const clientLayer = CloudflareGatewayChatClientLive.pipe(
					Layer.provide(
						Layer.mergeAll(
							Layer.succeed(CloudflareAiGatewayBinding, ai),
							Layer.succeed(CloudflareGatewayChatConfig, {
								collectLog: true,
								gatewayId,
								route,
								surface: "generate-api",
							}),
							DiagramGenerationPolicyLive,
							// Jev narrows an untyped request's families on the same binding; a host
							// binding without `run` routes it by its words alone.
							ai.run
								? workersAiFamilyNarrowingLayer({ ai: { run: ai.run.bind(ai) } })
								: Layer.empty,
						),
					),
				);
				client = yield* Effect.cached(
					Layer.buildWithScope(clientLayer, scope).pipe(
						Effect.map((context) => Context.get(context, DiagramGenerationClient)),
					),
				);
				byGateway.set(clientKey, client);
			}
			return yield* client;
		});

		return StudioGeneration.of({
			generate: Effect.fn("playground.generation.generate")(function* (input) {
				const env = yield* StudioBindings;
				const model =
					input.model && !isLegacyCliDefaultModel(input.model)
						? input.model
						: studioAi.generateModel;
				const route = gatewayChatRouteForModel(model);
				if (!env.AI) {
					return yield* DiagramGenerationConfigurationError.make({
						message: "AI Gateway generation is not configured in this Worker environment (env.AI).",
						provider: route.provider,
					});
				}
				const client = yield* clientForBindings(env.AI, studioAi.gatewayId, route);
				const logos = logosNamedIn(
					// @effect-diagnostics-next-line globalJsonInEffect:off -- The prompt adapter preserves the exact JSON text appended for an existing base diagram.
					input.base ? `${input.prompt}\n${JSON.stringify(input.base)}` : input.prompt,
				);
				return yield* client.generate({
					model,
					prompt: {
						id: "sketchi-generate",
						...(logos.length > 0 ? { logos } : {}),
						...(input.base ? { base: input.base } : {}),
						...(asksForStyling(input.prompt) ? { styling: true } : {}),
						request: input.prompt,
						...(input.type ? { requestedType: input.type } : {}),
					},
				});
			}),
		});
	}),
);
