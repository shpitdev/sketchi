import { Cause, Effect, Option, Schedule, Schema } from "effect";
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http";
import { AsyncResult } from "effect/reactivity";

export class IconQueryError extends Schema.TaggedError<
	IconQueryError,
	{ readonly brand: unique symbol }
>()("IconQueryError", { message: Schema.String }) {}

export const loadPublished = Effect.fn("Icons.assets.load")(
	function* <A>(path: string, what: string, schema: Schema.Decoder<A>) {
		const response = yield* HttpClient.get(path).pipe(
			Effect.mapError(() => new IconQueryError({ message: `${what} could not be reached.` })),
		);
		if (response.status < 200 || response.status >= 300)
			return yield* Effect.fail(
				new IconQueryError({ message: `${what} returned HTTP ${response.status}.` }),
			);
		return yield* HttpClientResponse.schemaBodyJson(schema)(response).pipe(
			Effect.mapError(() => new IconQueryError({ message: `${what} could not be decoded.` })),
		);
	},
	Effect.provideService(FetchHttpClient.RequestInit, { cache: "no-cache" }),
);

export const retryOnce = Schedule.spaced("1 second").pipe(Schedule.upTo({ times: 1 }));

/** The whole list once it is in, and until then the part the page opened with. */
export const loadedIcons = <A>({
	firstIcons,
	icons,
}: {
	readonly firstIcons: AsyncResult.AsyncResult<A, IconQueryError>;
	readonly icons: AsyncResult.AsyncResult<A, IconQueryError>;
}) => Option.orElse(AsyncResult.value(icons), () => AsyncResult.value(firstIcons));

/** Why the first of these queries that failed did, or `null` while none has or it is being retried. */
export function failureMessage(
	...results: readonly AsyncResult.AsyncResult<unknown, IconQueryError>[]
): string | null {
	for (const result of results) {
		if (!AsyncResult.isFailure(result) || result.waiting) continue;
		const error = Cause.squash(result.cause);
		return error instanceof Error ? error.message : "Check your connection and try again.";
	}
	return null;
}
