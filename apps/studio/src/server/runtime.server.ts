// @effect-diagnostics asyncFunction:off -- The ReadableStream pull and cloned Response body adapters consume native Web Promises at this Effect boundary.
import {
	String as Str,
	Context,
	Deferred,
	Effect,
	Exit,
	FiberSet,
	Layer,
	ManagedRuntime,
	pipe,
	Scope,
} from "effect";
import "@tanstack/react-start/server-only";
import { type BuildRuntimeEnvironment } from "@sketchi/diagrams/build";
import {
	makeWorkersTelemetryLayer,
	SpanContent,
	toJsonValue,
	withTelemetryCorrelation,
	withTelemetryExport,
} from "@sketchi/observability";
import { correlationIdHeader, createId } from "./correlation.server";
import type { StudioEnv } from "./studio-env.server";
import { StudioAiModelLive } from "../features/chat/model.server";
import { StudioBuildHostLive, StudioBuildRequestLive } from "../features/build/capabilities.server";
import { StudioGenerationLive } from "../features/generate/service.server";
import { StudioCodeModeUsageLive } from "../features/build/usage-events.server";
import { StudioProjectsHttpLive, StudioLocalBucketLive } from "../features/projects/host.server";
import {
	StudioBindings,
	StudioRequestMetadata,
	type StudioPlatformBoundaryShape,
	type StudioRequestServices,
} from "./context.server";
export interface StudioRequestBoundary {
	readonly env: StudioEnv;
	readonly platform: StudioPlatformBoundaryShape;
	readonly request: Request;
}
/** Work one request leaves running: recording its response stream. */
class StudioStreamFibers extends Context.Service<
	StudioStreamFibers,
	FiberSet.FiberSet<unknown, unknown>
>()("@sketchi/studio/StudioStreamFibers") {}
const StudioTelemetryLive = makeWorkersTelemetryLayer({
	resource: { serviceName: "sketchi-studio" },
});
const StudioCoreLive = Layer.mergeAll(
	StudioAiModelLive,
	StudioBuildHostLive,
	StudioCodeModeUsageLive,
	StudioGenerationLive,
	StudioTelemetryLive,
);
export const StudioHostLive = StudioProjectsHttpLive.pipe(
	Layer.provideMerge(Layer.merge(StudioCoreLive, StudioLocalBucketLive)),
);
export type StudioHostServices = Layer.Success<typeof StudioHostLive>;
export type StudioRequestEffect<A, E = never> = Effect.Effect<
	A,
	E,
	StudioHostServices | BuildRuntimeEnvironment | StudioRequestServices
>;
export interface StudioRuntime {
	readonly dispose: () => Promise<void>;
	readonly run: <A, E>(
		effect: StudioRequestEffect<A, E>,
		boundary: StudioRequestBoundary,
	) => Promise<A>;
}
function runWithStudioRuntime<A, E>(
	runtime: ManagedRuntime.ManagedRuntime<StudioHostServices, never>,
	effect: StudioRequestEffect<A, E>,
	boundary: StudioRequestBoundary,
): Promise<A>;
// A recorded stream replaces the handler's Response with one of the same kind.
function runWithStudioRuntime<A, E>(
	runtime: ManagedRuntime.ManagedRuntime<StudioHostServices, never>,
	effect: StudioRequestEffect<A, E>,
	boundary: StudioRequestBoundary,
): Promise<A | Response> {
	const rayId = boundary.request.headers.get("cf-ray") ?? undefined;
	const program = Effect.gen(function* () {
		const streamFibers = yield* StudioStreamFibers;
		const url = new URL(boundary.request.url);
		const traceId =
			correlationIdHeader(boundary.request, "x-sketchi-trace-id") ?? createId("trace");
		// One run and attempt per request, so every span of it carries them.
		const runId = correlationIdHeader(boundary.request, "x-sketchi-run-id") ?? createId("run");
		const attemptId =
			correlationIdHeader(boundary.request, "x-sketchi-attempt-id") ?? createId("attempt");
		const requestRoute = normalizedRequestRoute(url.pathname);
		const requestAnnotations = {
			"request.method": boundary.request.method,
			"request.route": requestRoute,
		};
		const correlation = { attemptId, ...(rayId ? { rayId } : {}), runId, traceId };
		yield* Effect.annotateCurrentSpan({
			...requestAnnotations,
			...(rayId ? { "cf.ray_id": rayId } : {}),
			"http.request.headers": recordedHeaders(boundary.request.headers),
			"sketchi.attempt_id": attemptId,
			"sketchi.run_id": runId,
			"sketchi.trace_id": traceId,
			"url.full": boundary.request.url,
		});
		const requestSpan = yield* Effect.currentSpan;
		const runTrackedEffect = yield* FiberSet.runtimePromise(streamFibers)();
		const recordStreamEnd = (recorded: Effect.Effect<void>) =>
			boundary.platform.waitUntilPromise(
				runTrackedEffect(
					recorded.pipe(
						Effect.withSpan("playground.response.stream", { parent: requestSpan }),
						Effect.annotateSpans(requestAnnotations),
						Effect.annotateLogs(requestAnnotations),
						(streamProgram) => withTelemetryCorrelation(streamProgram, correlation),
					),
				).catch(() => undefined),
			);
		const baseRequestContext = pipe(
			Context.empty(),
			Context.add(StudioBindings, boundary.env),
			Context.add(StudioRequestMetadata, {
				attemptId,
				method: boundary.request.method,
				origin: url.origin,
				path: `${url.pathname}${url.search}`,
				request: boundary.request,
				runId,
				traceId,
			}),
		);
		const buildContext = yield* Effect.scoped(
			Layer.build(StudioBuildRequestLive).pipe(Effect.provide(baseRequestContext)),
		);
		const requestContext = Context.merge(baseRequestContext, buildContext);
		const result = yield* effect.pipe(
			Effect.provide(requestContext),
			Effect.annotateSpans(requestAnnotations),
			Effect.annotateLogs(requestAnnotations),
			(requestEffect) => withTelemetryCorrelation(requestEffect, correlation),
		);
		if (!(result instanceof Response)) return result;
		yield* Effect.annotateCurrentSpan({
			"http.response.headers": recordedHeaders(result.headers),
			"http.response.status_code": result.status,
		});
		if (!result.body) return result;
		if (!isEventStream(result)) {
			// Every other body is complete once the handler returns, so reading a copy now
			// records it on this span without delaying the response.
			yield* recordBody(result, SpanContent.httpResponseBody);
			return result;
		}
		// A stream passes through unchanged, keeping its backpressure and cancellation, and
		// a child span records what passed once it ends.
		const streamed = recordStreamedBody(result, result.body);
		recordStreamEnd(streamed.recorded);
		return streamed.response;
	});
	const request = Effect.gen(function* () {
		const services = yield* Effect.context<never>();
		const scope = yield* Scope.make();
		const streamFibers = yield* FiberSet.make<unknown, unknown>().pipe(Scope.provide(scope));
		// The request ends once its handler and stream have; closing its scope then
		// sends its spans.
		const end = FiberSet.awaitEmpty(streamFibers).pipe(
			Effect.andThen(Scope.close(scope, Exit.void)),
		);
		return yield* program.pipe(
			withTelemetryExport({ pipeline: boundary.env.TELEMETRY_SPANS, scope }),
			Effect.withSpan("playground.request"),
			Effect.provideService(StudioStreamFibers, streamFibers),
			Effect.ensuring(
				Effect.sync(() => boundary.platform.waitUntilPromise(Effect.runPromiseWith(services)(end))),
			),
		);
	});
	return runtime.runPromise(request, {
		signal: boundary.request.signal,
	});
}
// Credentials, not content: a session cookie or bearer token in a shared table would let
// anyone who reads it act as that user.
const credentialHeaders = new Set(["authorization", "cookie", "proxy-authorization", "set-cookie"]);
function recordedHeaders(headers: Headers): Record<string, string> {
	const recorded: Record<string, string> = {};
	for (const [name, value] of headers) {
		if (!credentialHeaders.has(name)) recorded[name] = value;
	}
	return recorded;
}
function isEventStream(response: Response): boolean {
	return Str.startsWith("text/event-stream")(response.headers.get("content-type") ?? "");
}
/** Passes a streamed body through unchanged and records the text that passed once it ends. */
function recordStreamedBody(
	response: Response,
	stream: ReadableStream<Uint8Array>,
): {
	readonly recorded: Effect.Effect<void>;
	readonly response: Response;
} {
	const ended = Deferred.makeUnsafe<{
		readonly complete: boolean;
		readonly text: string;
	}>();
	const decoder = new TextDecoder();
	let text = "";
	const end = (complete: boolean) => {
		text += decoder.decode();
		Deferred.doneUnsafe(ended, Effect.succeed({ complete, text }));
	};
	const reader = stream.getReader();
	let cancelling = false;
	// Pulls one chunk per read, so the client's pace and its cancellation reach the source.
	const body = new ReadableStream<Uint8Array>(
		{
			async pull(controller) {
				try {
					const chunk = await reader.read();
					// Cancellation closes pending reads before the source's finalizers finish.
					if (cancelling) return;
					if (chunk.done) {
						end(true);
						controller.close();
						return;
					}
					text += decoder.decode(chunk.value, { stream: true });
					controller.enqueue(chunk.value);
				} catch (error) {
					if (cancelling) return;
					end(false);
					controller.error(error);
				}
			},
			// Give the source time to end its spans, but don't lose the entire request's telemetry
			// if cleanup stalls. A span that ends after the grace period may be lost.
			async cancel(reason) {
				cancelling = true;
				try {
					await Effect.runPromise(
						Effect.promise(() => reader.cancel(reason)).pipe(Effect.timeoutOption("1 second")),
					);
				} finally {
					end(false);
				}
			},
		},
		{ highWaterMark: 0 },
	);
	return {
		recorded: Effect.flatMap(Deferred.await(ended), (stream) =>
			Effect.annotateCurrentSpan({
				[SpanContent.httpResponseBody]: stream.text,
				// The client went away before the stream ended; the text is what it received.
				...(stream.complete ? {} : { "http.response.body.complete": false }),
			}),
		),
		response: new Response(body, response),
	};
}
function isTextBody(contentType: string): boolean {
	return (
		contentType === "" ||
		Str.startsWith("text/")(contentType) ||
		/\bjson\b|\bxml\b|x-www-form-urlencoded|javascript/.test(contentType)
	);
}
/** Records a copy of a complete response body on the current span; the original stays unread. */
function recordBody(message: Response, attribute: string): Effect.Effect<void> {
	if (!message.body) return Effect.void;
	if (message.bodyUsed) return Effect.annotateCurrentSpan(`${attribute}_error`, "already read");
	const copy = message.clone();
	const text = isTextBody(message.headers.get("content-type") ?? "");
	return Effect.tryPromise(async (): Promise<string | Uint8Array> =>
		text ? copy.text() : new Uint8Array(await copy.arrayBuffer()),
	).pipe(
		Effect.matchEffect({
			onFailure: (error) =>
				Effect.annotateCurrentSpan(`${attribute}_error`, toJsonValue(error.cause)),
			onSuccess: (body) => Effect.annotateCurrentSpan(attribute, body),
		}),
	);
}
function normalizedRequestRoute(pathname: string): string {
	const routePatterns: ReadonlyArray<readonly [RegExp, string]> = [
		[/^\/api\/v1\/artifacts\/[^/]+\/patch$/, "/api/v1/artifacts/:artifactId/patch"],
		[/^\/api\/v1\/artifacts\/[^/]+$/, "/api/v1/artifacts/:artifactId"],
		[/^\/api\/studio\/projects\/[^/]+$/, "/api/studio/projects/:projectId"],
		[/^\/api\/studio\/diagrams\/[^/]+$/, "/api/studio/diagrams/:diagramId"],
		[/^\/artifacts\/[^/]+\/edit$/, "/artifacts/:artifactId/edit"],
		[/^\/artifacts\/[^/]+$/, "/artifacts/:artifactId"],
		[/^\/diagrams\/[^/]+\/edit$/, "/diagrams/:diagramId/edit"],
		[/^\/diagrams\/[^/]+$/, "/diagrams/:diagramId"],
		[/^\/examples\/[^/]+$/, "/examples/:exampleId"],
		[/^\/projects\/[^/]+$/, "/projects/:projectId"],
	];
	for (const [pattern, route] of routePatterns) {
		if (pattern.test(pathname)) return route;
	}
	const staticRoutes = new Set([
		"/",
		"/api/studio/chat",
		"/api/studio/projects",
		"/api/studio/projects/from-artifact",
		"/api/v1/flowcharts/build",
		"/api/v1/canvases/create",
		"/api/v1/generate",
		"/api/v1/mindmaps/build",
		"/api/v1/sequences/build",
		"/codemode-export-harness",
		"/projects",
	]);
	return staticRoutes.has(pathname) ? pathname : "/unmatched";
}
export function makeStudioRuntime(): StudioRuntime {
	const runtime = ManagedRuntime.make(StudioHostLive);
	return {
		dispose: () => runtime.dispose(),
		run: (effect, boundary) => runWithStudioRuntime(runtime, effect, boundary),
	};
}
const studioRuntime = makeStudioRuntime();
export const runStudioEffect = studioRuntime.run;
