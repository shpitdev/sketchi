import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";

import { PREVIEW_DATA_STAGE, stageName } from "./stage";
import { Telemetry } from "./telemetry";

export interface AppData {
	readonly communityIcons: Cloudflare.D1.Database;
	readonly artifacts: Cloudflare.R2.Bucket;
	readonly spans?: Cloudflare.Pipelines.Stream;
}

// No span storage: Pipelines have no local emulation, and `alchemy dev` must not create them in
// the account.
export const DevData = Effect.fn("infra.devData")(function* (stage: string) {
	const communityIcons = yield* Cloudflare.D1.Database("CommunityIcons", {
		name: stageName(stage, "sketchi-community-icons"),
		migrations: "./migrations/community-icons",
	});
	const artifacts = yield* Cloudflare.R2.Bucket("StudioArtifacts", {
		name: `sketchi-studio-codemode-artifacts-${stage}`,
	});
	return { communityIcons, artifacts } satisfies AppData;
});

export const Data = Effect.fn("infra.data")(function* (stage: string) {
	const telemetry = yield* Telemetry(stage);
	return { ...(yield* DevData(stage)), spans: telemetry.spans } satisfies AppData;
});

// Staging and every PR preview bind this shared data instead of creating their own, so they never
// reach production data.
export const PreviewData = Effect.gen(function* () {
	const from = { stage: PREVIEW_DATA_STAGE };
	return {
		communityIcons: yield* Cloudflare.D1.Database.ref("CommunityIcons", from),
		artifacts: yield* Cloudflare.R2.Bucket.ref("StudioArtifacts", from),
		spans: yield* Cloudflare.Pipelines.Stream.ref("TelemetrySpans", from),
	} satisfies AppData;
});
