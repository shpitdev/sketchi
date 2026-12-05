/**
 * Draw the icon catalog by hand: `draw` runs the draw service's engine over
 * every catalog mark without a recipe, `sheets` lays the results out for
 * review, `summary` writes the ledger, and `promote` turns recognized marks
 * into catalog recipes. See README.md.
 */
import { join, resolve } from "node:path";

import { NodeRuntime } from "@effect/platform-node";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { getIconSourceFile, iconManifest, nodeLogoIcons } from "@sketchi/icon-catalog/catalog";
import { iconAuthorModel } from "@sketchi/icon-draw";
import { Config, Console, Effect, FileSystem, Option, Schema } from "effect";
import { CliError, Command, Flag } from "effect/cli";

import { attemptCeilingUsd, drawMark, REVIEW_NOTE_MAX_BYTES, reviewNoteFits } from "./draw-mark";
import { promote } from "./promote";
import { readRecipe, writeRecipeSheets } from "./recipe-sheets";
import { runBatch } from "./runner";
import { marksToDraw, type SelectOptions } from "./selection";
import { writeSheets } from "./sheets";
import { MarkRecordJson, RunStore } from "./store";
import { ledgerCsv, summaryMarkdown } from "./summary";

const workspaceRoot = resolve(import.meta.dirname, "../../..");
const catalogRoot = join(workspaceRoot, "packages/icons/catalog");
const recipesDir = join(catalogRoot, "recipes");
const runRoot = (run: string) => join(workspaceRoot, ".memory/icon-batch", run);

/** A bad flag, file or environment value, reported without a stack. */
class UsageError extends Schema.TaggedError<UsageError, { readonly brand: unique symbol }>()(
	"UsageError",
	{ message: Schema.String },
) {}

const fail = (message: string) => Effect.fail(new UsageError({ message }));

const loadSvg = Effect.fnUntraced(function* (slug: string) {
	const file = getIconSourceFile(slug);
	if (file === undefined) return undefined;
	const fs = yield* FileSystem.FileSystem;
	return yield* fs.readFileString(join(catalogRoot, "svg", file));
});

const recipeSlugs = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	return new Set(
		(yield* fs.readDirectory(recipesDir))
			.filter((file) => file.endsWith(".json"))
			.map((file) => file.slice(0, -".json".length)),
	);
});

const selectMarks = (drawn: ReadonlySet<string>, options?: SelectOptions) =>
	Effect.try({
		try: () => marksToDraw(nodeLogoIcons, drawn, options),
		catch: (cause) =>
			new UsageError({ message: String(cause instanceof Error ? cause.message : cause) }),
	});

const author = (value: string) => {
	const model = iconAuthorModel(value);
	return model ? Effect.succeed(model) : fail(`${value} is not an icon author model.`);
};

const decodeNotes = Schema.decodeUnknownEffect(
	Schema.fromJsonString(Schema.Record(Schema.String, Schema.String)),
);

const reviewNotes = Effect.fnUntraced(function* (file: Option.Option<string>) {
	const notes = new Map<string, string>();
	if (Option.isNone(file)) return notes;
	const fs = yield* FileSystem.FileSystem;
	const value = yield* decodeNotes(yield* fs.readFileString(file.value)).pipe(
		Effect.mapError(
			() =>
				new UsageError({
					message: "--notes expects an object mapping mark slugs to reviewer notes.",
				}),
		),
	);
	for (const [slug, note] of Object.entries(value)) {
		if (!reviewNoteFits(note)) {
			return yield* fail(
				`--notes: ${slug} needs a text note of at most ${REVIEW_NOTE_MAX_BYTES} UTF-8 bytes.`,
			);
		}
		notes.set(slug, note);
	}
	return notes;
});

const writeLedger = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const store = yield* RunStore;
	const records = yield* store.records;
	const remaining = (yield* selectMarks(yield* recipeSlugs)).filter(
		(mark) => !records.some((record) => record.slug === mark.slug && record.status !== undefined),
	).length;
	yield* fs.writeFileString(join(store.root, "ledger.csv"), ledgerCsv(records));
	const markdown = summaryMarkdown(records, { remaining });
	yield* fs.writeFileString(join(store.root, "summary.md"), markdown);
	yield* Console.log(markdown.trimEnd());
});

const positive = (name: string) =>
	Flag.filter(
		(value: number) => value > 0,
		() => `--${name} must be a positive number.`,
	);
const slugList = (value: string) => value.split(",").map((slug) => slug.trim());
const run = Flag.String("run").pipe(
	Flag.withDefault("catalog"),
	Flag.withDescription("The run's directory under .memory/icon-batch."),
);
const slugs = Flag.String("slugs").pipe(
	Flag.withDescription("Comma-separated mark slugs."),
	Flag.optional,
);

/** Each command reads and writes the run named by its `--run` flag. */
const inRun =
	<I extends { readonly run: string }, A, E, R>(handler: (input: I) => Effect.Effect<A, E, R>) =>
	(input: I) =>
		handler(input).pipe(
			// @effect-diagnostics-next-line strictEffectProvide:off -- Each command opens the run its --run flag names.
			Effect.provide(RunStore.layer(runRoot(input.run))),
		);

const draw = Command.make(
	"draw",
	{
		run,
		slugs,
		sample: Flag.Finite("sample").pipe(
			positive("sample"),
			Flag.withDescription("A spread across collections: this many marks."),
			Flag.optional,
		),
		concurrency: Flag.Finite("concurrency").pipe(Flag.withDefault(4), positive("concurrency")),
		cap: Flag.Finite("cap").pipe(
			Flag.withDefault(60),
			positive("cap"),
			Flag.withDescription("Spend cap in USD."),
		),
		author: Flag.String("author").pipe(
			Flag.withDefault("source"),
			Flag.withDescription("First author: a model, or source to let the mark choose."),
		),
		retry: Flag.String("retry").pipe(Flag.withDefault("claude-opus-5-5")),
		notes: Flag.String("notes").pipe(
			Flag.withDescription("JSON mapping slugs to reviewer notes for a redraw."),
			Flag.optional,
		),
	},
	inRun((input) =>
		Effect.gen(function* () {
			const accountId = (yield* Config.String("CLOUDFLARE_ACCOUNT_ID").pipe(
				Config.withDefault(""),
			)).trim();
			if (!accountId) return yield* fail("CLOUDFLARE_ACCOUNT_ID is required.");
			const token = yield* Config.String("CF_AIG_TOKEN").pipe(Config.withDefault(""));
			if (!token) return yield* fail("Set CF_AIG_TOKEN to Sketchi's AI Gateway token.");
			const marks = yield* selectMarks(yield* recipeSlugs, {
				...Option.match(input.slugs, {
					onNone: () => ({}),
					onSome: (value) => ({ slugs: slugList(value) }),
				}),
				...Option.match(input.sample, {
					onNone: () => ({}),
					onSome: (sample) => ({ sample }),
				}),
			});
			const notes = yield* reviewNotes(input.notes);
			const fs = yield* FileSystem.FileSystem;
			const loadCatalogSvg = (slug: string) =>
				loadSvg(slug).pipe(Effect.provideService(FileSystem.FileSystem, fs));
			const access = { accountId, token };
			const store = yield* RunStore;
			const outcome = yield* runBatch({
				marks,
				concurrency: input.concurrency,
				spendCapUsd: input.cap,
				authors: {
					first: input.author === "source" ? "source" : yield* author(input.author),
					retry: yield* author(input.retry),
				},
				ceilingUsd: (model, mark) => attemptCeilingUsd(model, notes.get(mark.slug)),
				draw: (mark, model, attempt) => {
					const note = notes.get(mark.slug);
					return drawMark(access, {
						slug: mark.slug,
						name: mark.name,
						author: model,
						traceId: `icon-batch-${input.run}-${mark.slug}-${attempt}`,
						loadCatalogSvg,
						...(note === undefined ? {} : { note }),
					});
				},
				log: (line) => process.stdout.write(`${line}\n`),
			}).pipe(
				Effect.catchTag("BatchWriteError", (error) =>
					Effect.gen(function* () {
						yield* Console.error(error.message);
						for (const record of error.unwritten) {
							yield* Console.error(
								`${join(store.marksDir, `${record.slug}.json`)}:\n${yield* Schema.encodeEffect(MarkRecordJson)(record)}`,
							);
						}
						return undefined;
					}),
				),
			);
			if (outcome === undefined) return yield* setExitCode(1);
			if (outcome.unresolved.length > 0) {
				yield* Console.error(
					`Unresolved attempts (ceiling charged; not replayed): ${outcome.unresolved.join(", ")}. Reconcile their mark records before retrying them.`,
				);
			}
			yield* Console.log(
				`${outcome.settled} settled, ${outcome.pending} pending, $${outcome.spentUsd.toFixed(2)} accounted${outcome.capped ? " (stopped at the spend cap)" : ""}.`,
			);
			yield* writeLedger;
		}),
	),
).pipe(Command.withDescription("Draw every catalog mark without a recipe, within the spend cap."));

const sheets = Command.make(
	"sheets",
	{ run },
	inRun(() =>
		Effect.gen(function* () {
			const store = yield* RunStore;
			const written = yield* writeSheets(loadSvg, join(store.root, "sheets"));
			yield* Console.log(written.join("\n"));
		}),
	),
).pipe(Command.withDescription("Write the run's review contact sheets."));

const summary = Command.make(
	"summary",
	{ run },
	inRun(() => writeLedger),
).pipe(Command.withDescription("Write the run's ledger.csv and summary.md."));

const promoteCommand = Command.make(
	"promote",
	{
		run,
		reject: Flag.String("reject").pipe(
			Flag.withDescription("A file of slugs the review rejected."),
			Flag.optional,
		),
		replace: Flag.Boolean("replace").pipe(
			Flag.withDefault(false),
			Flag.withDescription("Replace recipes that already exist."),
		),
	},
	inRun((input) =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const store = yield* RunStore;
			const rejected = new Set(
				Option.isSome(input.reject)
					? (yield* fs.readFileString(input.reject.value)).split(/[\s,]+/u).filter(Boolean)
					: [],
			);
			const { written, skipped } = yield* promote(yield* store.records, recipesDir, rejected, {
				replace: input.replace,
			});
			yield* Console.log(`Wrote ${written.length} recipes to ${recipesDir}.`);
			for (const { slug, reason } of skipped) yield* Console.log(`skipped ${slug}: ${reason}`);
		}),
	),
).pipe(Command.withDescription("Write recognized marks' recipes into the catalog."));

const recipeSheets = Command.make(
	"recipe-sheets",
	{
		slugs,
		collection: Flag.String("collection").pipe(Flag.optional),
		theme: Flag.Literals("theme", ["light", "dark"]).pipe(Flag.withDefault("light")),
	},
	(input) =>
		Effect.gen(function* () {
			const drawn = yield* recipeSlugs;
			const collection = Option.getOrUndefined(input.collection);
			const icons = Option.isSome(input.slugs)
				? slugList(input.slugs.value)
				: iconManifest.icons
						.filter((icon) => icon.collection === collection && drawn.has(icon.slug))
						.map((icon) => icon.slug);
			if (icons.length === 0) return yield* fail("Name a --collection with recipes, or --slugs.");
			const marks = yield* Effect.forEach(icons, (slug) =>
				Effect.all({
					slug: Effect.succeed(slug),
					name: Effect.succeed(iconManifest.icons.find((icon) => icon.slug === slug)?.name ?? slug),
					svg: loadSvg(slug),
					recipe: readRecipe(recipesDir, slug),
				}),
			);
			const written = yield* writeRecipeSheets(
				marks,
				input.theme,
				join(workspaceRoot, ".memory/icon-batch/recipe-sheets"),
				collection ?? "recipes",
			);
			yield* Console.log(written.join("\n"));
		}),
).pipe(Command.withDescription("Lay committed recipes out on light or dark contact sheets."));

const iconBatch = Command.make("icon-batch").pipe(
	Command.withDescription("Draw the icon catalog by hand. See tools/icon-batch/README.md."),
	Command.withSubcommands([draw, sheets, summary, promoteCommand, recipeSheets]),
);

const setExitCode = (code: number) =>
	Effect.sync(() => {
		process.exitCode = code;
	});

const main = Command.run(iconBatch, { version: "0.0.0" }).pipe(
	Effect.catch((error) =>
		// effect/cli has already presented a usage problem.
		CliError.isCliError(error)
			? setExitCode(2)
			: Console.error(`icon-batch: ${error.message}`).pipe(Effect.andThen(setExitCode(1))),
	),
	// @effect-diagnostics-next-line strictEffectProvide:off -- The entrypoint supplies Node's file system, path and process services.
	Effect.provide(NodeServices.layer),
);

NodeRuntime.runMain(main);
