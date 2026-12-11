import { Array, Console, Effect, FileSystem, Option, Predicate, Schema, String } from "effect";
import { SecureRandom } from "effect/crypto";

import { opsError, output } from "../process";

/**
 * Moves Studio drawings from `studio/drawings/<diagram>.json` to
 * `studio/drawings/<diagram>/<revision>.json` and names the revision on the diagram record.
 * Idempotent: a record that already names a revision is left alone unless an old-key drawing
 * reappeared (written by the pre-revision Worker after an earlier run), which then becomes a
 * newer revision.
 */
export const MIGRATE_DRAWING_REVISIONS_HELP = `Give every Studio diagram record a drawing revision.

Prints the plan by default; --apply performs it. Uses the cf CLI's login; set
CLOUDFLARE_ACCOUNT_ID when the login can reach more than one account.
--keep-old-keys copies without deleting the old drawing keys, so a Worker that
still reads them keeps working; a later run without it deletes them.`;

const ListedObjects = Schema.Array(Schema.Struct({ key: Schema.String, etag: Schema.String }));
const decodeListing = Schema.decodeUnknownEffect(Schema.fromJsonString(ListedObjects));
const DiagramRecordJson = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown));
const decodeRecord = Schema.decodeUnknownEffect(DiagramRecordJson);
const encodeRecord = Schema.encodeEffect(DiagramRecordJson);
const PAGE_SIZE = 1000;

interface MigrationOptions {
	readonly apply: boolean;
	readonly bucket: string;
	readonly keepOldKeys: boolean;
}

export const migrateDrawingRevisions = Effect.fn("ops.studio.migrateDrawingRevisions")(function* (
	options: MigrationOptions,
) {
	const fs = yield* FileSystem.FileSystem;
	const random = yield* SecureRandom.SecureRandom;
	const bucket = ["--bucket-name", options.bucket];
	const list = Effect.fn("ops.studio.list")(function* (prefix: string) {
		const listed = yield* decodeListing(
			yield* output("cf", [
				"r2",
				"objects",
				"list",
				...bucket,
				"--prefix",
				prefix,
				"--per-page",
				`${PAGE_SIZE}`,
			]),
		).pipe(Effect.mapError(() => opsError(`Could not read the listing of ${prefix}.`)));
		if (listed.length >= PAGE_SIZE)
			return yield* opsError(`${prefix} holds ${PAGE_SIZE}+ objects; page through them first.`);
		return listed;
	});
	const etagOf = (key: string) =>
		Effect.map(list(key), (listed) =>
			Array.findFirst(listed, (object) => object.key === key).pipe(
				Option.map((object) => object.etag),
				Option.getOrUndefined,
			),
		);
	const read = (key: string) =>
		output("cf", ["r2", "objects", "get", key, ...bucket, "--text", "--quiet"]);
	const write = Effect.fn("ops.studio.write")(function* (key: string, body: string) {
		const file = yield* fs.makeTempFileScoped({ suffix: ".json" });
		yield* fs.writeFileString(file, body);
		yield* output("cf", [
			"r2",
			"objects",
			"put",
			key,
			...bucket,
			"--content-type",
			"application/json",
			"--file",
			file,
			"--quiet",
		]);
	}, Effect.scoped);
	const remove = (key: string) =>
		output("cf", ["r2", "objects", "delete", key, ...bucket, "--force", "--quiet"]);
	const step = <E, R>(description: string, effect: Effect.Effect<unknown, E, R>) =>
		Console.log(`${options.apply ? "" : "would "}${description}`).pipe(
			Effect.andThen(options.apply ? Effect.asVoid(effect) : Effect.void),
		);

	const records = yield* list("studio/diagrams/");
	const oldDrawings = new Set(
		(yield* list("studio/drawings/"))
			.map((object) => object.key)
			.filter((key) => /^studio\/drawings\/[^/]+\.json$/u.test(key)),
	);
	let changed = 0;
	for (const listed of records) {
		const text = yield* read(listed.key);
		const record = yield* decodeRecord(text).pipe(
			Effect.mapError(() => opsError(`${listed.key} is not a JSON object.`)),
		);
		const id = record["id"];
		if (typeof id !== "string") return yield* opsError(`${listed.key} has no diagram id.`);
		const diagram = encodeURIComponent(id);
		const oldKey = `studio/drawings/${diagram}.json`;
		const current = Predicate.isString(record["drawingRevision"])
			? record["drawingRevision"]
			: undefined;
		const hasOld = oldDrawings.has(oldKey);
		if (current !== undefined && !hasOld) continue;
		const oldText = hasOld ? yield* read(oldKey) : undefined;
		const currentKey =
			current === undefined ? undefined : `studio/drawings/${diagram}/${current}.json`;
		if (current !== undefined && currentKey !== undefined && oldText !== undefined) {
			const revisionText = yield* read(currentKey).pipe(Effect.orElseSucceed(() => undefined));
			if (revisionText === oldText) {
				if (!options.keepOldKeys) {
					changed++;
					yield* step(`delete ${oldKey}, already copied to ${currentKey}`, remove(oldKey));
				}
				continue;
			}
		}
		changed++;
		const revision = `rev_${String.replaceAll(yield* random.uuidV4(), "-", "")}`;
		const revisionKey = `studio/drawings/${diagram}/${revision}.json`;
		yield* Console.log(
			`${id}: ${current === undefined ? "first revision" : `old key changed after revision ${current}`}`,
		);
		if (oldText !== undefined)
			yield* step(`copy ${oldKey} to ${revisionKey}`, write(revisionKey, oldText));
		// R2's HTTP API has no conditional put, so the record is re-checked right before it is
		// replaced; a record changed since it was read is left for the next run.
		yield* step(
			`set ${listed.key} drawingRevision ${revision}`,
			Effect.gen(function* () {
				if ((yield* etagOf(listed.key)) !== listed.etag)
					return yield* opsError(`${listed.key} changed during the migration; run it again.`);
				const updated = yield* encodeRecord({ ...record, drawingRevision: revision }).pipe(
					Effect.mapError(() => opsError(`${listed.key} could not be encoded.`)),
				);
				yield* write(listed.key, updated);
			}),
		);
		if (oldText !== undefined && !options.keepOldKeys)
			yield* step(`delete ${oldKey}`, remove(oldKey));
		if (currentKey !== undefined)
			yield* step(`delete superseded ${currentKey}`, remove(currentKey).pipe(Effect.ignore));
	}
	yield* Console.log(
		`${records.length} diagram records; ${changed} ${options.apply ? "migrated" : "to migrate"}.`,
	);
});
