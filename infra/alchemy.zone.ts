import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import { adopt } from "alchemy/AdoptPolicy";
import { protect } from "alchemy/RemovalPolicy";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";

import { isProduction, stageRefusal } from "./src/stage";

const zoneId = "0bfe018cf9957b1f3e90e5a6cf7a1d51";

export default Alchemy.Stack(
	"sketchi-app-zone",
	{ providers: Cloudflare.providers(), state: Cloudflare.state() },
	Effect.gen(function* () {
		const stage = yield* Alchemy.Stage;
		if (!isProduction(stage)) return yield* Effect.die(new Error("Use stage production"));
		const allowProduction = yield* Config.String("SKETCHI_ALLOW_PRODUCTION").pipe(
			Config.withDefault(""),
		);
		const refusal = stageRefusal(stage, allowProduction === "1", yield* Alchemy.ALCHEMY_DEV);
		if (refusal) return yield* Effect.die(new Error(refusal));

		yield* Cloudflare.Zone.Setting("MinimumTLS", {
			zoneId,
			settingId: "min_tls_version",
			value: "1.2",
		});
		yield* Cloudflare.DNS.Record("Dmarc", {
			zoneId,
			name: "_dmarc.sketchi.app",
			type: "TXT",
			content: '"v=DMARC1; p=reject;"',
		});
		yield* Cloudflare.DNS.Record("Spf", {
			zoneId,
			name: "sketchi.app",
			type: "TXT",
			content: '"v=spf1 -all"',
		});
		return {};
	}).pipe(adopt(true), protect()),
);
