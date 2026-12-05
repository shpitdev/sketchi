import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Output from "alchemy/Output";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";

import { telemetryNames } from "./telemetry-names";
import spansSchema from "../../packages/observability/spans.schema.json" with { type: "json" };

/**
 * Span storage for one stage: a Pipelines stream the Workers write to, feeding an Iceberg table
 * in the stage's own telemetry bucket.
 */
export const Telemetry = Effect.fn("infra.telemetry")(function* (stage: string) {
	const names = telemetryNames(stage);
	// The sink and catalog maintenance write the table with an R2 Data Catalog token. It comes from
	// the environment, so the deploy token never needs to mint tokens.
	const catalogToken = yield* Config.Redacted("SKETCHI_TELEMETRY_CATALOG_TOKEN");

	const bucket = yield* Cloudflare.R2.Bucket("TelemetryBucket", {
		name: names.bucket,
	});
	const catalog = yield* Cloudflare.R2.DataCatalog("TelemetryCatalog", {
		bucket,
		compaction: { state: "enabled", targetSizeMb: "128" },
		snapshotExpiration: { state: "enabled", maxSnapshotAge: "7d", minSnapshotsToKeep: 5 },
		token: catalogToken,
	});

	const spans = yield* Cloudflare.Pipelines.Stream("TelemetrySpans", {
		name: names.stream,
		schema: spansSchema as Cloudflare.Pipelines.StreamFieldsSchema,
		http: false,
	});
	const sink = yield* Cloudflare.Pipelines.Sink("TelemetrySpansCatalog", {
		name: names.sink,
		type: "r2_data_catalog",
		catalog,
		table: { namespace: "observability", name: "spans" },
		token: catalogToken,
		rollingPolicy: { intervalSeconds: 60 },
		format: { type: "parquet", compression: "zstd" },
	});
	yield* Cloudflare.Pipelines.Pipeline("TelemetrySpansToCatalog", {
		name: names.pipeline,
		sql: Output.interpolate`INSERT INTO ${sink.name} SELECT * FROM ${spans.name}`,
	});

	return { bucket, spans };
});
