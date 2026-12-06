import "@tanstack/react-start/server-only";

import { createId } from "@sketchi/observability";
import { Result, Schema } from "effect";

import type { StudioRequestMetadataShape } from "./context.server";

const decodeCorrelationId = Schema.decodeUnknownResult(
	Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,64}$/)),
);

function correlationIdHeader(request: Request, name: string): string | undefined {
	const decoded = decodeCorrelationId(request.headers.get(name)?.trim());
	return Result.isSuccess(decoded) ? decoded.success : undefined;
}

/** The request's metadata, with its trace, run and attempt from the caller's headers or new. */
export function studioRequestMetadata(request: Request): StudioRequestMetadataShape {
	const url = new URL(request.url);
	return {
		attemptId: correlationIdHeader(request, "x-sketchi-attempt-id") ?? createId("attempt"),
		method: request.method,
		origin: url.origin,
		path: `${url.pathname}${url.search}`,
		request,
		runId: correlationIdHeader(request, "x-sketchi-run-id") ?? createId("run"),
		traceId: correlationIdHeader(request, "x-sketchi-trace-id") ?? createId("trace"),
	};
}
