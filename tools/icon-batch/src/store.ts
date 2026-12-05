import { IconRecipeSchema } from "@sketchi/drawing";
import { AuthorTurnOutcome, ICON_AUTHOR_MODELS, IconJudgeVerdict } from "@sketchi/icon-draw";
import { Context, Data, Effect, FileSystem, Layer, Path, type PlatformError, Schema } from "effect";

const IconAuthorModel = Schema.Literals(ICON_AUTHOR_MODELS);

/**
 * An author model, or `"source"`: the engine's own choice from the mark once it
 * is read (`iconAuthorFor`), as the draw service makes when a request names none.
 */
export const BatchAuthor = Schema.Union([IconAuthorModel, Schema.Literal("source")]);
export type BatchAuthor = typeof BatchAuthor.Type;

/** An attempt as the ledger keeps it; its previews are PNG files beside the record. */
export const StoredAttempt = Schema.Struct({
	/** The model that drew; absent when a draw left to the source failed before reading it. */
	author: Schema.optionalKey(IconAuthorModel),
	startedAt: Schema.String,
	/** Drawn: a recipe came back (recognized or not). Failed: no recipe. */
	outcome: Schema.Literals(["drawn", "failed"]),
	error: Schema.optionalKey(Schema.Struct({ tag: Schema.String, message: Schema.String })),
	recipe: Schema.optionalKey(IconRecipeSchema),
	judge: Schema.optionalKey(IconJudgeVerdict),
	rounds: Schema.optionalKey(Schema.Number),
	accepted: Schema.optionalKey(Schema.Boolean),
	turns: Schema.optionalKey(Schema.Array(AuthorTurnOutcome)),
	calls: Schema.Number,
	inputTokens: Schema.Number,
	outputTokens: Schema.Number,
	cacheReadTokens: Schema.Number,
	cacheWriteTokens: Schema.Number,
	ms: Schema.Number,
	/** What the gateway's logs priced the attempt at; absent while any call is unpriced. */
	costUsd: Schema.optionalKey(Schema.Number),
	/** Token estimate or attempt ceiling when the charge is unknown. */
	estimatedCostUsd: Schema.Number,
	logIds: Schema.Array(Schema.String),
});
export interface StoredAttempt extends Schema.Schema.Type<typeof StoredAttempt> {}

export const MarkRecord = Schema.Struct({
	slug: Schema.String,
	name: Schema.String,
	collection: Schema.String,
	attempts: Schema.Array(StoredAttempt),
	/**
	 * Absent until the mark is settled; a run resumes a mark without one.
	 * Recognized: the judge picked the drawing's source out of its look-alikes.
	 */
	status: Schema.optionalKey(Schema.Literals(["recognized", "unrecognized", "failed"])),
	/** The attempt whose drawing stands for the mark: the recognized one, else the last drawn. */
	chosen: Schema.optionalKey(Schema.Number),
	/** The next attempt (at attempts.length) may have dispatched. Replace it with the result atomically. */
	reservation: Schema.optionalKey(
		Schema.Struct({ author: BatchAuthor, startedAt: Schema.String, ceilingUsd: Schema.Number }),
	),
});
export interface MarkRecord extends Schema.Schema.Type<typeof MarkRecord> {}

/** A mark record as one line of JSON, for recovery output. */
export const MarkRecordJson = Schema.fromJsonString(MarkRecord);
const decodeRecord = Schema.decodeUnknownEffect(MarkRecordJson);
const encodeRecordFile = Schema.encodeEffect(Schema.fromJsonString(MarkRecord, { space: "\t" }));

/** A mark record on disk that is not a whole, valid record. */
export class MarkRecordError extends Data.TaggedError("MarkRecordError")<{
	readonly message: string;
	readonly cause: Schema.SchemaError;
}> {}

/** Spend of one attempt: the gateway's price when known, else the estimate. */
export function attemptCost(attempt: StoredAttempt): number {
	return attempt.costUsd ?? attempt.estimatedCostUsd;
}

export function recordCost(record: MarkRecord): number {
	return (
		record.attempts.reduce((sum, attempt) => sum + attemptCost(attempt), 0) +
		(record.reservation?.ceilingUsd ?? 0)
	);
}

/**
 * One run's files: a JSON record per mark under `marks/`, the chosen and
 * retried drawings' previews under `previews/`. Every write replaces a whole
 * file, so a run stopped at any point resumes from what is on disk.
 */
export class RunStore extends Context.Service<
	RunStore,
	{
		readonly root: string;
		readonly marksDir: string;
		readonly records: Effect.Effect<
			readonly MarkRecord[],
			PlatformError.PlatformError | MarkRecordError
		>;
		readonly save: (
			record: MarkRecord,
		) => Effect.Effect<void, PlatformError.PlatformError | Schema.SchemaError>;
		readonly previewPath: (slug: string, attempt: number, size: 28 | 112) => string;
		readonly savePreviews: (
			slug: string,
			attempt: number,
			previews: { readonly png28: string; readonly png112: string },
		) => Effect.Effect<void, PlatformError.PlatformError>;
	}
>()("@sketchi/icon-batch/RunStore") {
	static readonly make = Effect.fn("sketchi.iconBatch.store")(function* (root: string) {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const marksDir = path.join(root, "marks");
		const previewsDir = path.join(root, "previews");
		const previewPath = (slug: string, attempt: number, size: 28 | 112) =>
			path.join(previewsDir, `${slug}.${attempt}.${size}.png`);
		// A temp sibling renamed over the target keeps every record whole.
		const replace = (
			target: string,
			write: (temp: string) => Effect.Effect<void, PlatformError.PlatformError>,
		) => write(`${target}.tmp`).pipe(Effect.andThen(fs.rename(`${target}.tmp`, target)));

		return RunStore.of({
			root,
			marksDir,
			records: Effect.gen(function* () {
				yield* fs.makeDirectory(marksDir, { recursive: true });
				const files = (yield* fs.readDirectory(marksDir))
					.filter((file) => file.endsWith(".json"))
					.sort();
				return yield* Effect.forEach(files, (file) => {
					const recordPath = path.join(marksDir, file);
					return fs
						.readFileString(recordPath)
						.pipe(
							Effect.flatMap((text) =>
								decodeRecord(text).pipe(
									Effect.mapError(
										(cause) =>
											new MarkRecordError({ message: `${recordPath}: ${cause.message}`, cause }),
									),
								),
							),
						);
				});
			}),
			save: (record) =>
				Effect.gen(function* () {
					const text = yield* encodeRecordFile(record);
					yield* fs.makeDirectory(marksDir, { recursive: true });
					yield* replace(path.join(marksDir, `${record.slug}.json`), (temp) =>
						fs.writeFileString(temp, `${text}\n`),
					);
				}),
			previewPath,
			savePreviews: (slug, attempt, previews) =>
				Effect.gen(function* () {
					yield* fs.makeDirectory(previewsDir, { recursive: true });
					for (const [size, png] of [
						[28, previews.png28],
						[112, previews.png112],
					] as const) {
						yield* replace(previewPath(slug, attempt, size), (temp) =>
							fs.writeFile(temp, Buffer.from(png, "base64")),
						);
					}
				}),
		});
	});

	static readonly layer = (root: string) => Layer.effect(RunStore, RunStore.make(root));
}
