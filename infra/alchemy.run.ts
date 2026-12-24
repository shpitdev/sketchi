import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Config from "effect/Config";
import * as RemovalPolicy from "alchemy/RemovalPolicy";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import { Apps } from "./src/apps";
import { Data, DevData, PreviewData } from "./src/data";
import {
	deploysWorkerPreviews,
	isProduction,
	PREVIEW_DATA_STAGE,
	stageRefusal,
	STAGING_STAGE,
} from "./src/stage";

const optional = (name: string) =>
	Config.String(name).pipe(Config.option, Effect.map(Option.getOrUndefined));

export default Alchemy.Stack(
	"sketchi",
	{
		providers: Cloudflare.providers(),
		// Not Alchemy's default state store Worker, which other projects in the account share.
		state: Layer.unwrap(
			Effect.gen(function* () {
				return (yield* Alchemy.ALCHEMY_DEV)
					? Alchemy.localState()
					: Cloudflare.state({ workerName: "sketchi-alchemy-state" });
			}).pipe(Effect.orDie),
		),
	},
	Effect.gen(function* () {
		const stage = yield* Alchemy.Stage;
		const dev = yield* Alchemy.ALCHEMY_DEV;
		const allowProduction = yield* Config.String("SKETCHI_ALLOW_PRODUCTION").pipe(
			Config.withDefault(""),
		);
		const refusal = stageRefusal(stage, allowProduction === "1", dev);
		if (refusal) return yield* Effect.die(new Error(refusal));
		// Alchemy silently adopts a same-named D1 database or bucket it can't prove it owns, and
		// deletes what leaves the stack. Production, staging and the shared preview data refuse any
		// plan that deletes or replaces.
		if (!dev && stage === PREVIEW_DATA_STAGE) {
			yield* Data(stage).pipe(RemovalPolicy.protect(true));
			return {};
		}
		const apps = yield* Effect.gen(function* () {
			const data = dev
				? yield* DevData(stage)
				: deploysWorkerPreviews(stage)
					? yield* PreviewData
					: yield* Data(stage);
			return yield* Apps({ stage, dev, data, webHostnames: yield* optional("SKETCHI_WEB_DOMAIN") });
		}).pipe(RemovalPolicy.protect(!dev && (isProduction(stage) || stage === STAGING_STAGE)));
		return {
			web: apps.web.url,
			editor: apps.editor.url,
			icons: apps.icons.url,
			studio: apps.studio.url,
		};
	}),
);
