// @effect-diagnostics asyncFunction:off -- This in-memory R2 stand-in implements the platform Promise interface.
import { Array, DateTime, String as Str } from "effect";

import type {
	StudioObjectBucket,
	StudioObjectBucketBody,
	StudioObjectBucketListOptions,
	StudioObjectBucketListResult,
	StudioObjectBucketObject,
	StudioObjectMetadata,
} from "../bucket.server";

export class MemoryStudioObjectBucket implements StudioObjectBucket {
	readonly objects = new Map<string, string | Uint8Array>();
	readonly metadata = new Map<string, StudioObjectMetadata>();
	private writes = 0;

	async head(key: string) {
		return this.objects.has(key) ? (this.metadata.get(key) ?? null) : null;
	}

	async delete(key: string): Promise<unknown> {
		this.objects.delete(key);
		this.metadata.delete(key);
		return null;
	}

	async get(key: string): Promise<StudioObjectBucketObject | null> {
		const value = this.objects.get(key);
		if (value === undefined) {
			return null;
		}

		const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;

		return {
			...(this.metadata.get(key) ?? {
				uploaded: DateTime.toDateUtc(DateTime.makeUnsafe(0)),
				etag: "fixture",
			}),
			size: bytes.byteLength,
			arrayBuffer: async () => {
				const buffer = new ArrayBuffer(bytes.byteLength);
				new Uint8Array(buffer).set(bytes);
				return buffer;
			},
			text: async () => (typeof value === "string" ? value : new TextDecoder().decode(value)),
		};
	}

	async put(
		key: string,
		value: StudioObjectBucketBody,
		options?: { onlyIf?: { etagMatches: string } },
	): Promise<StudioObjectMetadata | null> {
		const expected = options?.onlyIf?.etagMatches;
		if (expected !== undefined && this.metadata.get(key)?.etag !== expected) return null;
		this.objects.set(key, typeof value === "string" ? value : new Uint8Array(value));
		this.writes += 1;
		const metadata = {
			uploaded: DateTime.toDateUtc(DateTime.nowUnsafe()),
			etag: `write-${this.writes}`,
		};
		this.metadata.set(key, metadata);
		return metadata;
	}

	async list(options: StudioObjectBucketListOptions): Promise<StudioObjectBucketListResult> {
		return {
			objects: Array.map(
				Array.filter([...this.objects.keys()], (key) => Str.startsWith(options.prefix)(key)).sort(),
				(key) => ({ key }),
			),
			truncated: false,
		};
	}
}
