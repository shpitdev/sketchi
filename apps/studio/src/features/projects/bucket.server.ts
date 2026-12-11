import { Context, Effect, Layer, Schema } from "effect";

import {
	failureMessage,
	StudioDecodeError,
	StudioNotFoundError,
	StudioStorageError,
	type StudioResourceKind,
} from "./errors.server";

export interface StudioObjectMetadata {
	readonly uploaded: Date;
	readonly etag: string;
}

export interface StudioObjectBucketObject extends StudioObjectMetadata {
	readonly size?: number;
	arrayBuffer?(): Promise<ArrayBuffer>;
	text(): Promise<string>;
}

export type StudioObjectBucketBody = string | ArrayBuffer | Uint8Array;

interface StudioObjectBucketListEntry {
	key: string;
}

export interface StudioObjectBucketListOptions {
	cursor?: string;
	prefix: string;
}

export interface StudioObjectBucketListResult {
	cursor?: string;
	objects: readonly StudioObjectBucketListEntry[];
	truncated?: boolean;
}

export interface StudioObjectBucket {
	delete?(key: string): Promise<unknown>;
	head(key: string): Promise<StudioObjectMetadata | null>;
	get(key: string): Promise<StudioObjectBucketObject | null>;
	put(
		key: string,
		value: StudioObjectBucketBody,
		options?: {
			httpMetadata?: {
				contentType?: string;
			};
			/** R2 returns null, writing nothing, when the stored object's etag differs. */
			onlyIf?: { etagMatches: string };
		},
	): Promise<StudioObjectMetadata | null>;
	list(options: StudioObjectBucketListOptions): Promise<StudioObjectBucketListResult>;
}

export interface StudioObjectStoreShape {
	readonly head: (key: string) => Effect.Effect<StudioObjectMetadata | null, StudioStorageError>;
	readonly delete: (key: string) => Effect.Effect<void, StudioStorageError>;
	readonly getText: (
		key: string,
	) => Effect.Effect<{ readonly etag: string; readonly text: string } | null, StudioStorageError>;
	readonly list: (
		options: StudioObjectBucketListOptions,
	) => Effect.Effect<StudioObjectBucketListResult, StudioStorageError>;
	readonly put: (
		key: string,
		value: StudioObjectBucketBody,
		options?: {
			readonly httpMetadata?: {
				readonly contentType?: string;
			};
		},
	) => Effect.Effect<StudioObjectMetadata, StudioStorageError>;
	/** Writes only while the stored object still has `etag`; returns null otherwise. */
	readonly putIfUnchanged: (
		key: string,
		value: StudioObjectBucketBody,
		etag: string,
	) => Effect.Effect<StudioObjectMetadata | null, StudioStorageError>;
}

export class StudioObjectStore extends Context.Service<StudioObjectStore, StudioObjectStoreShape>()(
	"@sketchi/studio/projects/StudioObjectStore",
) {}

function storageError(operation: "delete" | "get" | "head" | "list" | "put", target: string) {
	return (cause: unknown) =>
		StudioStorageError.make({
			cause,
			message: failureMessage(cause, "Studio persistence failed."),
			operation,
			target,
		});
}

export function makeStudioObjectStoreLayer(bucket: StudioObjectBucket) {
	return Layer.succeed(
		StudioObjectStore,
		StudioObjectStore.of({
			head: Effect.fn("studioPersistence.objectStore.head")((key: string) =>
				Effect.tryPromise({ try: () => bucket.head(key), catch: storageError("head", key) }),
			),
			delete: Effect.fn("studioPersistence.objectStore.delete")(function* (key: string) {
				const deleteObject = bucket.delete?.bind(bucket);
				if (!deleteObject) {
					return yield* Effect.fail(
						storageError(
							"delete",
							key,
						)(new Error("Studio persistence object deletion is unavailable.")),
					);
				}

				yield* Effect.tryPromise({
					try: () => deleteObject(key),
					catch: storageError("delete", key),
				});
			}),
			getText: Effect.fn("studioPersistence.objectStore.get")(function* (key: string) {
				const object = yield* Effect.tryPromise({
					try: () => bucket.get(key),
					catch: storageError("get", key),
				});
				if (!object) return null;
				const text = yield* Effect.tryPromise({
					try: () => object.text(),
					catch: storageError("get", key),
				});
				return { etag: object.etag, text };
			}),
			list: Effect.fn("studioPersistence.objectStore.list")(function* (
				options: StudioObjectBucketListOptions,
			) {
				return yield* Effect.tryPromise({
					try: () => bucket.list(options),
					catch: storageError("list", options.prefix),
				});
			}),
			put: Effect.fn("studioPersistence.objectStore.put")(function* (
				key: string,
				value: StudioObjectBucketBody,
				options?: {
					readonly httpMetadata?: { readonly contentType?: string };
				},
			) {
				// R2 has no abortable put. Wait for the one atomic object operation to
				// settle before releasing ownership; interruption cannot compensate it.
				const metadata = yield* Effect.tryPromise({
					try: () => bucket.put(key, value, options),
					catch: storageError("put", key),
				}).pipe(Effect.uninterruptible);
				if (!metadata)
					return yield* storageError("put", key)(new Error("R2 did not return object metadata."));
				return metadata;
			}),
			putIfUnchanged: Effect.fn("studioPersistence.objectStore.putIfUnchanged")(function* (
				key: string,
				value: StudioObjectBucketBody,
				etag: string,
			) {
				return yield* Effect.tryPromise({
					try: () =>
						bucket.put(key, value, {
							httpMetadata: { contentType: "application/json" },
							onlyIf: { etagMatches: etag },
						}),
					catch: storageError("put", key),
				}).pipe(Effect.uninterruptible);
			}),
		}),
	);
}

export function makeStudioJsonPersistence(objectStore: StudioObjectStoreShape) {
	const readVersioned = Effect.fn("studioPersistence.readJson")(function* <
		S extends Schema.ConstraintCodec<unknown>,
	>(key: string, schema: S, resource: StudioResourceKind, id: string) {
		const stored = yield* objectStore.getText(key);
		if (stored === null) return yield* StudioNotFoundError.make({ id, resource });
		const value = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(schema))(
			stored.text,
		).pipe(
			Effect.mapError((cause) =>
				StudioDecodeError.make({
					cause,
					key,
					message: "Stored Studio data could not be decoded.",
					operation: "decode",
				}),
			),
		);
		return { etag: stored.etag, value };
	});
	const read = <S extends Schema.ConstraintCodec<unknown>>(
		key: string,
		schema: S,
		resource: StudioResourceKind,
		id: string,
	) => Effect.map(readVersioned(key, schema, resource, id), ({ value }) => value);
	const encode = Effect.fn("studioPersistence.encodeJson")(function* <
		S extends Schema.ConstraintCodec<unknown>,
	>(key: string, schema: S, value: S["Type"]) {
		return yield* Schema.encodeEffect(Schema.fromJsonString(schema))(value).pipe(
			Effect.mapError((cause) =>
				StudioDecodeError.make({
					cause,
					key,
					message: "Studio persistence failed.",
					operation: "encode",
				}),
			),
		);
	});
	const put = Effect.fn("studioPersistence.putJson")(function* <
		S extends Schema.ConstraintCodec<unknown>,
	>(key: string, schema: S, value: S["Type"]) {
		const json = yield* encode(key, schema, value);
		return yield* objectStore.put(key, json, { httpMetadata: { contentType: "application/json" } });
	});
	const putIfUnchanged = Effect.fn("studioPersistence.putJsonIfUnchanged")(function* <
		S extends Schema.ConstraintCodec<unknown>,
	>(key: string, schema: S, value: S["Type"], etag: string) {
		return yield* objectStore.putIfUnchanged(key, yield* encode(key, schema, value), etag);
	});
	return { put, putIfUnchanged, read, readVersioned };
}
