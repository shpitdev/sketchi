import { String as Str } from "effect";
import { SecureRandom } from "effect/crypto";

export function createId(prefix: string): string {
	return `${prefix}_${Str.replaceAll("-", "")(SecureRandom.uuidV4Unsafe())}`;
}
