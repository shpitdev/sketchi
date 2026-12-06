import { String as Str } from "effect";
import { SecureRandom } from "effect/crypto";

/** A new prefixed ID, such as `run_` and 32 hex digits. */
export function createId(prefix: string): string {
	return `${prefix}_${Str.replaceAll("-", "")(SecureRandom.uuidV4Unsafe())}`;
}
