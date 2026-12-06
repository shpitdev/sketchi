import {
	makeWorkersTelemetryLayer,
	SpanContent,
	withTelemetryCorrelation,
	withTelemetryExport,
	type TelemetryCorrelationInput,
	type TelemetryExportTarget,
	type TelemetryPipeline,
} from "@sketchi/observability";
import {
	ByteSize,
	Context,
	Effect,
	Exit,
	Layer,
	Option,
	Result,
	Scheduler,
	Schema,
	Scope,
} from "effect";
import { McpProtocol, McpServer } from "effect/ai";
import {
	HttpIncomingMessage,
	HttpMiddleware,
	HttpRouter,
	HttpServer,
	HttpServerRequest,
	HttpServerRespondable,
	HttpServerResponse,
} from "effect/http";

/** What one inner MCP request carries: the app's request services and the IDs its spans get. */
export interface McpRequestContext<R> {
	readonly services: Context.Context<R>;
	readonly correlation: TelemetryCorrelationInput;
}

/** One app's MCP server. `R` are the services its tools need per request; `context` supplies them. */
export interface McpHost<R> {
	readonly name: string;
	readonly version: string;
	/** Telemetry resource name. */
	readonly serviceName: string;
	/** Name of each MCP request's root span. */
	readonly spanName: string;
	/** Record each response's status and body on the root span. */
	readonly recordResponse: boolean;
	readonly registrations: Layer.Layer<
		never,
		never,
		McpServer.McpServer | McpServer.McpRequest.From<"Requires", R>
	>;
	readonly pipeline: TelemetryPipeline | undefined;
	readonly context: (request: Request) => McpRequestContext<R>;
}

/** One native Effect MCP web handler, owned by a single HTTP request. */
interface McpWebHandler {
	/** `replay` marks the boundary's own initialize, which must not export telemetry. */
	readonly fetch: (request: Request, options: { readonly replay: boolean }) => Promise<Response>;
	readonly dispose: () => Promise<void>;
}

/** Request-owned export target and correlation, never captured in registrations. */
class McpRequestTelemetry extends Context.Service<
	McpRequestTelemetry,
	{ readonly target: TelemetryExportTarget; readonly correlation: TelemetryCorrelationInput }
>()("cloudflare/McpRequestTelemetry") {}

/** One request's native server; services, correlation and export come from that request. */
function requestMcpHandler<R>(host: McpHost<R>, origin: string | null): McpWebHandler {
	// Closed when the handler is disposed, after the response body, so late spans are sent too.
	const scope = Scope.makeUnsafe();
	const app = McpServer.layerHttp({
		name: host.name,
		version: host.version,
		path: "/mcp",
		protocols: [McpProtocol.v2025_11_25, McpProtocol.v2025_06_18, McpProtocol.v2025_03_26],
		allowedOrigins: origin === null ? [] : [origin],
		// McpHost ties what `context` supplies to what the tools require; the native layer
		// types cannot follow a generic `R`, so the handler's context is unchecked here.
		// @effect-diagnostics-next-line unsafeEffectTypeAssertion:off -- McpHost<R> checks the request services at the call site.
		registrations: host.registrations as Layer.Layer<never, never, McpServer.McpServer>,
	}).pipe(
		Layer.provide(HttpServer.layerServices),
		Layer.provideMerge(makeWorkersTelemetryLayer({ resource: { serviceName: host.serviceName } })),
		Layer.provideMerge(Layer.succeed(HttpMiddleware.TracerDisabledWhen, () => true)),
		Layer.provideMerge(Layer.succeed(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync"))),
	);
	const runtime = HttpRouter.toWebHandler(app, {
		disableLogger: true,
		middleware: (effect) =>
			Effect.gen(function* () {
				const { target, correlation } = yield* McpRequestTelemetry;
				const request = yield* HttpServerRequest.HttpServerRequest;
				return yield* effect.pipe(
					Effect.tap((response) =>
						host.recordResponse
							? Effect.annotateCurrentSpan({
									"http.response.status_code": response.status,
									...(response.body._tag === "Uint8Array"
										? {
												[SpanContent.httpResponseBody]: new TextDecoder().decode(
													response.body.body,
												),
											}
										: {}),
								})
							: Effect.void,
					),
					withTelemetryExport(target),
					Effect.withSpan(host.spanName, {
						attributes: { "http.request.method": request.method },
					}),
					(program) => withTelemetryCorrelation(program, correlation),
				);
			}),
	});
	return {
		dispose: () =>
			Effect.runPromise(
				Effect.promise(runtime.dispose).pipe(Effect.ensuring(Scope.close(scope, Exit.void))),
			),
		fetch(request, { replay }) {
			const { services, correlation } = host.context(request);
			const rayId = request.headers.get("cf-ray");
			return runtime.handler(
				request,
				Context.add(services, McpRequestTelemetry, {
					target: { pipeline: replay ? undefined : host.pipeline, scope },
					correlation: { ...(rayId ? { rayId } : {}), ...correlation },
				}),
			);
		},
	};
}

const SESSION_HEADER = "mcp-session-id";
const VERSION_HEADER = "mcp-protocol-version";
// Streamable HTTP: a client that sends no version header speaks 2025-03-26.
const DEFAULT_PROTOCOL_VERSION = "2025-03-26";

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
const decodeMethod = Schema.decodeUnknownOption(
	Schema.fromJsonString(Schema.Struct({ method: Schema.String })),
);

/**
 * Returns a response without any native session header and releases the
 * request's handler once that body is fully read or cancelled, so streamed
 * tool output is never cut short.
 */
const releaseAfterBody = (response: Response, release: () => void) => {
	const headers = new Headers(response.headers);
	headers.delete(SESSION_HEADER);
	const reader = response.body?.getReader();
	if (reader === undefined) release();
	const body =
		reader &&
		new ReadableStream<Uint8Array>({
			pull: (controller) =>
				reader.read().then(
					(chunk) => {
						if (!chunk.done) return controller.enqueue(chunk.value);
						controller.close();
						release();
					},
					(cause: unknown) => {
						release();
						throw cause;
					},
				),
			cancel: (reason) => reader.cancel(reason).finally(release),
		});
	return new Response(body, { status: response.status, statusText: response.statusText, headers });
};

/**
 * Serves one MCP HTTP request without sessions, as production did before
 * Effect MCP: every POST gets a fresh native handler, so nothing a client
 * relies on lives between requests and no idle gap or eviction can lose it.
 *
 * Effect serves the 2025 revisions only through sessions, so a request
 * other than `initialize` is preceded by an `initialize` on its own handler,
 * negotiating the version the client sent. The client's own `initialize`
 * passes through and its session header is dropped, so none is ever issued.
 */
export const serveStatelessMcp = Effect.fn("cloudflare.mcp.stateless")(function* <R>(
	request: Request,
	host: McpHost<R>,
	waitUntil: (promise: Promise<unknown>) => void,
) {
	if (request.method === "OPTIONS")
		return new Response(null, {
			status: 204,
			headers: {
				"Access-Control-Allow-Origin": "*",
				"Access-Control-Allow-Methods": "POST, OPTIONS",
				"Access-Control-Allow-Headers": "Content-Type, MCP-Protocol-Version",
			},
		});
	// Bound the body once here; the native transport stays the only protocol decoder.
	const body =
		request.body === null
			? undefined
			: yield* HttpServerRequest.fromWeb(request).arrayBuffer.pipe(
					Effect.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.mebibytes(1)),
					Effect.result,
				);
	if (body !== undefined && Result.isFailure(body)) {
		const response = yield* HttpServerRespondable.toResponse(body.failure);
		return HttpServerResponse.toWeb(HttpServerResponse.setHeader(response, "content-length", "0"));
	}
	const bytes = body?.success;
	const method =
		request.method === "POST" && bytes !== undefined
			? Option.getOrUndefined(decodeMethod(new TextDecoder().decode(bytes)))?.method
			: undefined;
	const handler = requestMcpHandler(host, request.headers.get("origin"));
	let released = false;
	const release = () => {
		if (released) return;
		released = true;
		waitUntil(handler.dispose());
	};
	const call = (outgoing: Request, replay: boolean) =>
		Effect.promise(() => handler.fetch(outgoing, { replay }));
	const prime = (message: object, session?: string) => {
		const origin = request.headers.get("origin");
		return Effect.flatMap(encodeJson({ jsonrpc: "2.0", ...message }), (body) =>
			call(
				new Request(request.url, {
					method: "POST",
					headers: {
						"content-type": "application/json",
						accept: "application/json, text/event-stream",
						...(origin === null ? {} : { origin }),
						...(session === undefined ? {} : { [SESSION_HEADER]: session }),
					},
					body,
					signal: request.signal,
				}),
				true,
			),
		);
	};
	return yield* Effect.gen(function* () {
		const headers = new Headers(request.headers);
		headers.delete(SESSION_HEADER);
		if (method !== undefined && method !== "initialize") {
			const initialized = yield* prime({
				id: 0,
				method: "initialize",
				params: {
					protocolVersion: request.headers.get(VERSION_HEADER) ?? DEFAULT_PROTOCOL_VERSION,
					capabilities: {},
					clientInfo: { name: "sketchi-stateless", version: "1" },
				},
			});
			const session = initialized.headers.get(SESSION_HEADER);
			if (session === null) return releaseAfterBody(initialized, release);
			yield* Effect.promise(() => initialized.arrayBuffer());
			const ready = yield* prime({ method: "notifications/initialized" }, session);
			yield* Effect.promise(() => ready.arrayBuffer());
			headers.set(SESSION_HEADER, session);
		}
		const response = yield* call(
			new Request(request, { headers, ...(bytes === undefined ? {} : { body: bytes }) }),
			false,
		);
		return releaseAfterBody(response, release);
	}).pipe(Effect.onError(() => Effect.sync(release)));
});
