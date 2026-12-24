import { Effect } from "effect";

/**
 * Keeps every answer for the life of the Worker isolate. A request never waits on another request's
 * unfinished lookup: Workers cancel that lookup when the request that started it ends.
 */
export function rememberForIsolate<Key, Answer, E, R>(
	lookup: (key: Key) => Effect.Effect<Answer, E, R>,
) {
	const answers = new Map<Key, Answer>();
	return (key: Key) =>
		Effect.suspend(() => {
			const known = answers.get(key);
			return known === undefined
				? Effect.tap(lookup(key), (answer) => Effect.sync(() => answers.set(key, answer)))
				: Effect.succeed(known);
		});
}
