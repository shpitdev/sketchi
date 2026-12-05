// Span storage: one Pipeline stream per environment feeding an Iceberg table in that
// environment's telemetry bucket. `resources` prints the map. The Alchemy stack in infra/ owns
// both: production in the `production` stage, previews in the `preview` stage.
import { Console, Effect } from "effect";

import { requiredEnv } from "../outputs";
import { opsError } from "../process";

const accountId = requiredEnv("CLOUDFLARE_ACCOUNT_ID");
const PROJECT = "sketchi";
const NAMESPACE = "observability";
const TABLE = "spans";
export const ENVIRONMENTS = ["production", "preview"] as const;
export type TelemetryEnvironment = (typeof ENVIRONMENTS)[number];

export function telemetryTarget(environment: TelemetryEnvironment, accountId: string) {
	const bucket = `${PROJECT}-telemetry-${environment}`;
	const stream = `${PROJECT}_telemetry_spans_${environment}`;
	const sink = `${stream}_catalog`;
	return {
		bucket,
		catalogUri: `https://catalog.cloudflarestorage.com/${accountId}/${bucket}`,
		environment,
		namespace: NAMESPACE,
		pipeline: `${stream}_to_catalog`,
		pipelineSql: `INSERT INTO ${sink} SELECT * FROM ${stream}`,
		sink,
		stream,
		table: TABLE,
		warehouse: `${accountId}_${bucket}`,
	};
}

export function telemetryEnvironments(environment: string) {
	if (environment === "all") return Effect.succeed([...ENVIRONMENTS]);
	return ENVIRONMENTS.includes(environment as TelemetryEnvironment)
		? Effect.succeed([environment as TelemetryEnvironment])
		: Effect.fail(
				opsError(`Unknown environment "${environment}". Use ${ENVIRONMENTS.join(" or ")}.`),
			);
}

export const printResources = Effect.fn("ops.telemetry.resources")(function* (environment: string) {
	const environments = yield* telemetryEnvironments(environment);
	const id = yield* accountId;
	yield* Console.log(
		// @effect-diagnostics-next-line globalJsonInEffect:off -- The catalog command writes the existing resource inventory JSON format.
		JSON.stringify({ resources: environments.map((env) => telemetryTarget(env, id)) }, null, 2),
	);
});
