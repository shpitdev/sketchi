import { workersAiJevLayer, type WorkersAiRunner } from "@sketchi/cloudflare/jev-workers-ai";
import { Context, Effect, Layer, Schema } from "effect";
import { Decision, DecisionModel } from "effect/ai";

import { CommunityIconModerationUnavailableError } from "./contracts";

const COMMUNITY_MODERATION_MODEL = "jev";

const COMMUNITY_MODERATION_THRESHOLD = 0.5;

const COMMUNITY_MODERATION_TIMEOUT_MS = 4_000;

interface CommunityIconModerationInput {
	readonly name: string;
	readonly words: readonly string[];
}

export interface CommunityIconModerationShape {
	readonly review: (
		input: CommunityIconModerationInput,
	) => Effect.Effect<{ readonly allowed: boolean }, CommunityIconModerationUnavailableError>;
}

export class CommunityIconModeration extends Context.Service<
	CommunityIconModeration,
	CommunityIconModerationShape
>()("@sketchi/community-icons/CommunityIconModeration") {}

const unfitDecision = Decision.make({
	input: Schema.Struct({ name: Schema.String, words: Schema.Array(Schema.String) }),
	decisions: {
		unfit: Decision.probability({
			instructions:
				"Would `name` or any of `words`, the label and text of a small icon in a public icon gallery, be unfit to show there?",
			criteria: {
				true: "It is a slur, hateful, sexual, violent, harassing, names or insults a private person, or advertises something, such as a link or contact details.",
				false:
					"It is an ordinary name for a thing, a product, a brand, a concept or a short label, even a blunt or informal one.",
			},
		}),
	},
});

const unavailable = (cause: unknown) =>
	CommunityIconModerationUnavailableError.make({ cause, message: "Moderation is unavailable." });

const makeJevCommunityModeration = Effect.gen(function* () {
	const model = yield* DecisionModel.DecisionModel;
	return CommunityIconModeration.of({
		review: Effect.fn("communityIcons.moderation.review")(function* (
			input: CommunityIconModerationInput,
		) {
			const { answers } = yield* DecisionModel.decide(unfitDecision, { input }).pipe(
				Effect.provideService(DecisionModel.DecisionModel, model),
				Effect.mapError(unavailable),
				Effect.timeoutOrElse({
					duration: COMMUNITY_MODERATION_TIMEOUT_MS,
					orElse: () =>
						Effect.fail(
							unavailable(
								new Error(`Jev did not answer within ${COMMUNITY_MODERATION_TIMEOUT_MS} ms.`),
							),
						),
				}),
			);
			const unfit = answers.unfit.probability;
			yield* Effect.annotateCurrentSpan("sketchi.community_icons.unfit", unfit);
			return { allowed: unfit < COMMUNITY_MODERATION_THRESHOLD };
		}),
	});
});

export const workersAiCommunityModerationLayer = (
	ai: WorkersAiRunner,
): Layer.Layer<CommunityIconModeration> =>
	Layer.effect(CommunityIconModeration, makeJevCommunityModeration).pipe(
		Layer.provide(workersAiJevLayer({ ai, model: COMMUNITY_MODERATION_MODEL })),
	);

export const unavailableCommunityModerationLayer: Layer.Layer<CommunityIconModeration> =
	Layer.succeed(
		CommunityIconModeration,
		CommunityIconModeration.of({
			review: () => Effect.fail(unavailable(new Error("No Workers AI binding is configured."))),
		}),
	);
