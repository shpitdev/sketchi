import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

/** Upstream providers whose keys the gateway holds, and the env var that supplies each key. */
const providerKeys = [{ provider: "anthropic", env: "SKETCHI_AI_KEY_ANTHROPIC" }] as const;

/**
 * Sketchi's own AI Gateway for a stage: authenticated, logged, capped, and BYOK: provider keys
 * live in the account's Secrets Store, never in a Worker. A key is declared only when its env var
 * is set, so a stage without keys still gets the gateway.
 */
export const AiGateway = Effect.fn("infra.aiGateway")(function* (stage: string) {
	const store = yield* Cloudflare.SecretsStore.Store("SecretsStore");
	const gateway = yield* Cloudflare.AI.Gateway("AiGateway", {
		id: `sketchi-${stage}`,
		authentication: true,
		collectLogs: true,
		storeId: store.storeId,
		workersAiBillingMode: "postpaid",
		spendLimits: {
			enabled: true,
			rules: [{ limit: 5, limitType: "cost", window: "1 day", technique: "sliding" }],
		},
	});

	for (const { provider, env } of providerKeys) {
		const value = yield* Config.option(Config.Redacted(env));
		if (Option.isNone(value)) continue;
		yield* Cloudflare.AI.ProviderKey(`AiGatewayKey-${provider}`, {
			gatewayId: gateway.gatewayId,
			providerSlug: provider,
			store: { storeId: store.storeId, accountId: store.accountId },
			value: value.value,
			defaultConfig: true,
		});
	}
	return gateway;
});
