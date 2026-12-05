import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Config from "effect/Config";
import * as RemovalPolicy from "alchemy/RemovalPolicy";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { Apps } from "./src/apps";
import { Data, PreviewData } from "./src/data";
import { isProduction, PREVIEW_DATA_STAGE, pullRequestNumber, stageRefusal } from "./src/stage";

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
		// deletes what leaves the stack. Production and the shared preview data refuse any plan that
		// deletes or replaces.
		if (stage === PREVIEW_DATA_STAGE) {
			yield* Data(stage).pipe(RemovalPolicy.protect(true));
			return {};
		}
		const apps = yield* Effect.gen(function* () {
			// A PR stage holds only Worker Previews, bound to the shared preview data.
			const data = pullRequestNumber(stage) ? yield* PreviewData : yield* Data(stage);
			return yield* Apps({ stage, data, webDomain: yield* optional("SKETCHI_WEB_DOMAIN") });
		}).pipe(RemovalPolicy.protect(isProduction(stage)));
		return {
			web: apps.web.url,
			editor: apps.editor.url,
			icons: apps.icons.url,
			studio: apps.studio.url,
		};
	}),
);
