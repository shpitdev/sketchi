// @effect-diagnostics globalJsonInEffect:off -- Preserve the JSON emitted to the deployment workflow or generated configuration consumer.
import { Console, Effect, FileSystem, Schema } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { workerProjectConfig, workerProjectIds } from "../../build-config/workers";

import { GateFailed, HELP, runGate } from "./ci-local/gate";
import { opsError, runInherited } from "./process";
import { DEFAULT_ENDPOINT, runSanity } from "./sanity";
import { printResources } from "./telemetry/catalog";
import { openDuckdb } from "./telemetry/db";

/** Sets the exit code a command reports without failing it. */
export class ExitCode extends Schema.TaggedError<ExitCode, { readonly brand: unique symbol }>()(
	"ExitCode",
	{
		code: Schema.Number,
	},
) {}

const exitWith = (code: number) => (code === 0 ? Effect.void : Effect.fail(new ExitCode({ code })));

const ciLocal = Command.make(
	"ci-local",
	{
		signoff: Flag.Boolean("signoff").pipe(
			Flag.withDefault(true),
			Flag.withDescription("Post the local-ci status on the PR head (--no-signoff skips it)."),
		),
		all: Flag.Boolean("all").pipe(
			Flag.withDefault(false),
			Flag.withDescription("Run every project and sampled routing."),
		),
		base: Flag.String("base").pipe(
			Flag.withDescription("Git commit/ref to compare with (default origin/main)."),
			Flag.optional,
		),
	},
	(options) => Effect.scoped(runGate(options)),
).pipe(
	Command.withDescription(HELP),
	Command.withShortDescription("Run the local CI gate and sign off the PR head."),
);

const dryRun = Command.make("dry-run", {}, () =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		for (const projectId of workerProjectIds) {
			const config = workerProjectConfig(projectId);
			if (!(yield* fs.exists(config.generatedWranglerConfigPath).pipe(Effect.orDie))) {
				return yield* opsError(
					`Missing generated Wrangler config for ${projectId}: ${config.generatedWranglerConfigPath}. Run the app builds first.`,
				);
			}
			const outDir = `.memory/wrangler-dry-runs/${projectId}/`;
			yield* fs.makeDirectory(outDir, { recursive: true }).pipe(Effect.orDie);
			yield* Console.log(
				`Dry-running ${config.projectId} -> ${config.workerName} with ${config.generatedWranglerConfigPath}`,
			);
			const code = yield* runInherited("node_modules/.bin/wrangler", [
				"deploy",
				"--dry-run",
				"--config",
				config.generatedWranglerConfigPath,
				"--outdir",
				outDir,
			]);
			if (code !== 0) {
				return yield* opsError(`Wrangler dry-run failed for ${projectId} with status ${code}.`);
			}
		}
	}),
).pipe(Command.withDescription("Dry-run every built Worker app's Wrangler deploy."));

const sanity = Command.make(
	"sanity",
	{
		endpoint: Flag.String("endpoint").pipe(Flag.withDefault(DEFAULT_ENDPOINT)),
		checks: Argument.String("check").pipe(Argument.variadic()),
	},
	(input) =>
		runSanity(input.endpoint, input.checks).pipe(
			Effect.flatMap((failed) => exitWith(failed > 0 ? 1 : 0)),
		),
).pipe(Command.withDescription("Run end-to-end sanity checks against a deployed Studio."));

const db = Command.make(
	"db",
	{ args: Argument.String("duckdb-args").pipe(Argument.variadic()) },
	(input) => openDuckdb(input.args),
).pipe(
	Command.withDescription(
		"Open DuckDB on the span catalogs. Pass --preview for previews; other arguments go to DuckDB.",
	),
);

const environment = Argument.String("environment").pipe(Argument.withDefault("all"));
const telemetry = Command.make("telemetry").pipe(
	Command.withShortDescription("Span storage resources."),
	Command.withSubcommands([
		Command.make("resources", { environment }, (input) => printResources(input.environment)).pipe(
			Command.withDescription("Print each environment's span storage resources."),
		),
	]),
);

export const ops = Command.make("ops").pipe(
	Command.withDescription("Sketchi operator commands."),
	Command.withSubcommands([ciLocal, dryRun, sanity, db, telemetry]),
);

export { GateFailed };
