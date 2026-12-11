import { Effect, Schema } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { HELP, runGate } from "./ci-local/gate";
import { DEFAULT_ENDPOINT, runSanity } from "./sanity";
import {
	MIGRATE_DRAWING_REVISIONS_HELP,
	migrateDrawingRevisions,
} from "./studio/migrate-drawing-revisions";
import { printResources } from "./telemetry/catalog";
import { openDuckdb } from "./telemetry/db";

/** @public The inferred error types of exported Effects name this branded class. */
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
			Flag.withDescription("Run every project."),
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

const studio = Command.make("studio").pipe(
	Command.withShortDescription("Studio stored data."),
	Command.withSubcommands([
		Command.make(
			"migrate-drawing-revisions",
			{
				bucket: Flag.String("bucket").pipe(
					Flag.withDescription("R2 bucket holding Studio records (studio/ prefix)."),
				),
				apply: Flag.Boolean("apply").pipe(
					Flag.withDefault(false),
					Flag.withDescription("Perform the plan instead of printing it."),
				),
				keepOldKeys: Flag.Boolean("keep-old-keys").pipe(
					Flag.withDefault(false),
					Flag.withDescription("Copy drawings without deleting their old keys."),
				),
			},
			migrateDrawingRevisions,
		).pipe(Command.withDescription(MIGRATE_DRAWING_REVISIONS_HELP)),
	]),
);

export const ops = Command.make("ops").pipe(
	Command.withDescription("Sketchi operator commands."),
	Command.withSubcommands([ciLocal, sanity, db, telemetry, studio]),
);
