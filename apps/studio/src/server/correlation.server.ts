import "@tanstack/react-start/server-only";

import { Result, Schema, String as Str } from "effect";
import { SecureRandom } from "effect/crypto";

const decodeCorrelationId = Schema.decodeUnknownResult(
	Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,64}$/)),
);

export function correlationIdHeader(request: Request, name: string): string | undefined {
	const decoded = decodeCorrelationId(request.headers.get(name)?.trim());
	return Result.isSuccess(decoded) ? decoded.success : undefined;
}

/** A new prefixed ID, such as `run_` and 32 hex digits. */
export function createId(prefix: string): string {
	return `${prefix}_${Str.replaceAll("-", "")(SecureRandom.uuidV4Unsafe())}`;
}
