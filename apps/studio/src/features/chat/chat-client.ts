import { Effect, Schema, Stream } from "effect";
import { AgUiSchema } from "effect/ai";
import { Sse } from "effect/encoding";
import { HttpClient, HttpClientRequest } from "effect/http";

export class StudioChatError extends Schema.TaggedError<
	StudioChatError,
	{ readonly brand: unique symbol }
>()("StudioChatError", { message: Schema.String }) {}

const STALE_PAGE = "Studio has changed. Reload this page and try again.";

/** The events of one reply as they arrive. It fails when the reply breaks off before its end. */
export const replyEvents = (payload: AgUiSchema.RunAgentInput) =>
	Stream.unwrap(
		Effect.gen(function* () {
			const request = yield* HttpClientRequest.post("/api/studio/chat").pipe(
				HttpClientRequest.schemaBodyJson(AgUiSchema.RunAgentInput)(payload),
			);
			const client = yield* HttpClient.HttpClient;
			const response = yield* client.execute(request);
			if (response.status === 404) return yield* new StudioChatError({ message: STALE_PAGE });
			if (response.status !== 200)
				return yield* new StudioChatError({ message: yield* response.text });
			if (!response.headers["content-type"]?.startsWith("text/event-stream"))
				return yield* new StudioChatError({ message: STALE_PAGE });
			let hasEnded = false;
			return response.stream.pipe(
				Stream.decodeText(),
				Stream.pipeThroughChannel(Sse.decodeDataSchema(AgUiSchema.Event)),
				Stream.mapEffect(({ data: event }) => {
					const isOfAnotherRun =
						(event.type === "RUN_STARTED" || event.type === "RUN_FINISHED") &&
						event.runId !== payload.runId;
					if (hasEnded || isOfAnotherRun)
						return Effect.fail(
							new StudioChatError({ message: "Sketchi sent an invalid response. Try again." }),
						);
					hasEnded = event.type === "RUN_FINISHED" || event.type === "RUN_ERROR";
					return Effect.succeed(event);
				}),
				Stream.concat(
					Stream.suspend(() =>
						hasEnded
							? Stream.empty
							: Stream.fail(
									new StudioChatError({
										message: "The connection ended before Sketchi finished. Try again.",
									}),
								),
					),
				),
			);
		}),
	);
