import "@tanstack/react-start/server-only";

import { SpanContent } from "@sketchi/observability";
import { ByteSize, Effect, Result, Schema } from "effect";
import { HttpIncomingMessage, type HttpServerRequest } from "effect/http";

export type JsonBody =
	| { readonly _tag: "TooLarge" }
	| { readonly _tag: "InvalidJson" }
	| { readonly _tag: "Body"; readonly body: unknown };

const decodeJson = Schema.decodeUnknownResult(Schema.fromJsonString(Schema.Unknown));

export const readJsonBody = Effect.fn("playground.http.readJsonBody")(function* (
	request: HttpServerRequest.HttpServerRequest,
	maxBytes: number,
	options: { readonly recordBody?: boolean } = {},
) {
	const read = yield* request.arrayBuffer.pipe(
		Effect.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.bytes(maxBytes)),
		Effect.result,
	);
	if (Result.isFailure(read)) {
		const reason = read.failure.reason;
		const tooLarge = reason._tag === "RequestParseError" && reason.reason === "BodyTooLarge";
		// A declared length over the cap is refused before reading; stop the upload before answering.
		const source = request.source;
		if (tooLarge && source instanceof Request && !source.bodyUsed && source.body) {
			const body = source.body;
			yield* Effect.promise(() =>
				body.cancel("Request byte limit exceeded").catch(() => undefined),
			);
		}
		yield* Effect.annotateCurrentSpan({
			"http.request.body.outcome": tooLarge ? "TooLarge" : "InvalidJson",
		});
		return tooLarge ? ({ _tag: "TooLarge" } as const) : ({ _tag: "InvalidJson" } as const);
	}
	const text = new TextDecoder().decode(read.success);
	const parsed = decodeJson(text);
	const body: JsonBody = Result.isSuccess(parsed)
		? { _tag: "Body", body: parsed.success }
		: { _tag: "InvalidJson" };
	yield* Effect.annotateCurrentSpan({
		"http.request.body.size": read.success.byteLength,
		"http.request.body.outcome": body._tag,
		...(options.recordBody === false ? {} : { [SpanContent.httpRequestBody]: text }),
	});
	return body;
});
