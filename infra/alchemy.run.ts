import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Config from "effect/Config";
import * as RemovalPolicy from "alchemy/RemovalPolicy";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { AiGateway } from "./src/ai-gateway";
import { Apps } from "./src/apps";
import { isProduction, stageRefusal } from "./src/stage";
import { Telemetry } from "./src/telemetry";

/** An optional stage input from the environment. */
const optional = (name: string) =>
	Config.String(name).pipe(Config.option, Effect.map(Option.getOrUndefined));

/** Sketchi's Cloudflare infrastructure: every Worker app and the resources it binds, per stage. */
export default Alchemy.Stack(
	"sketchi",
	{
		providers: Cloudflare.providers(),
		// Sketchi's own state store Worker, kept apart from other projects' stores in the account.
		state: Cloudflare.state({ workerName: "sketchi-alchemy-state" }),
	},
	Effect.gen(function* () {
		const stage = yield* Alchemy.Stage;
		const allowProduction = yield* Config.String("SKETCHI_ALLOW_PRODUCTION").pipe(
			Config.withDefault(""),
		);
		const refusal = stageRefusal(stage, allowProduction === "1");
		if (refusal) return yield* Effect.die(new Error(refusal));
		// Alchemy silently adopts a same-named D1 database or bucket it can't prove it owns, and
		// deletes what leaves the stack. Production refuses any plan that deletes or replaces.
		const { gateway, apps } = yield* Effect.gen(function* () {
			const telemetry = yield* Telemetry(stage);
			const gateway = yield* AiGateway(stage);
			const apps = yield* Apps({
				stage,
				spans: telemetry.spans,
				webDomain: yield* optional("SKETCHI_WEB_DOMAIN"),
				studioPreview: yield* optional("SKETCHI_STUDIO_PREVIEW"),
			});
			return { gateway, apps };
		}).pipe(RemovalPolicy.protect(isProduction(stage)));
		return {
			aiGateway: gateway.gatewayId,
			web: apps.web.url,
			editor: apps.editor.url,
			icons: apps.icons.url,
			studio: apps.studio.url,
			studioPreview: apps.studioPreview?.url,
		};
	}),
);
