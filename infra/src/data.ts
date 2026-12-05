import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";

import { PREVIEW_DATA_STAGE, stageName } from "./stage";
import { Telemetry } from "./telemetry";

/** The data resources the Worker apps bind. */
export interface AppData {
	readonly communityIcons: Cloudflare.D1.Database;
	readonly artifacts: Cloudflare.R2.Bucket;
	readonly spans: Cloudflare.Pipelines.Stream;
}

/** A stage's own data: the community icons D1, the Studio artifacts bucket and span storage. */
export const Data = Effect.fn("infra.data")(function* (stage: string) {
	const telemetry = yield* Telemetry(stage);
	const communityIcons = yield* Cloudflare.D1.Database("CommunityIcons", {
		name: stageName(stage, "sketchi-community-icons"),
	});
	const artifacts = yield* Cloudflare.R2.Bucket("StudioArtifacts", {
		name: `sketchi-studio-codemode-artifacts-${stage}`,
	});
	return { communityIcons, artifacts, spans: telemetry.spans } satisfies AppData;
});

/**
 * The `preview` stage's data, which every PR preview binds instead of creating its own: a PR
 * preview stays fast and cheap, and never reaches production data.
 */
export const PreviewData = Effect.gen(function* () {
	const from = { stage: PREVIEW_DATA_STAGE };
	return {
		communityIcons: yield* Cloudflare.D1.Database.ref("CommunityIcons", from),
		artifacts: yield* Cloudflare.R2.Bucket.ref("StudioArtifacts", from),
		spans: yield* Cloudflare.Pipelines.Stream.ref("TelemetrySpans", from),
	} satisfies AppData;
});
