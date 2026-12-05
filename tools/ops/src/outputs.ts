import { Config, Effect, Option } from "effect";

import { opsError } from "./process";

/** A trimmed environment value, or none when unset or blank. */
export function optionalEnv(name: string) {
	return Config.option(Config.String(name)).pipe(
		Effect.map((value) =>
			Option.filter(
				Option.map(value, (text) => text.trim()),
				Boolean,
			),
		),
		Effect.orDie,
	);
}

export const requiredEnv = Effect.fn("ops.env.required")(function* (name: string) {
	const value = yield* optionalEnv(name);
	if (Option.isNone(value)) return yield* opsError(`${name} is required.`);
	return value.value;
});
