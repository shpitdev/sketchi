import {
	CommunityHttpHandlers,
	CommunityHttpRequest,
	type CommunityEnv,
} from "@sketchi/community-icons";
import { IconCatalogHttpApi } from "@sketchi/icon-catalog/http-api";
import { CommunityHttpApi } from "@sketchi/community-icons/http-api";
import {
	makeWorkersTelemetryLayer,
	SpanContent,
	withTelemetryCorrelation,
	withTelemetryExport,
	type TelemetryExportTarget,
	type TelemetryPipeline,
	type TelemetrySpanSink,
} from "@sketchi/observability";
import { Array, Context, Effect, Exit, Layer, Scheduler, Scope, String } from "effect";
import { SecureRandom } from "effect/crypto";
import { Headers, HttpMiddleware, HttpRouter, HttpServer, HttpServerResponse } from "effect/http";
import { HttpApi, HttpApiBuilder, OpenApi } from "effect/http-api";

import { type IconAssetsBinding, IconSource } from "./features/catalog/catalog.server";
import { IconCatalogHttpHandlers } from "./features/catalog/http.server";
import { PackPublicationApi } from "./features/packs/publication-api";
import {
	type ExcalidrawPublishEnv,
	PackPublicationHttpHandlers,
	PublicationRequest,
} from "./features/packs/publication.server";
import { ICONS_CORS_HEADERS } from "./shared/cors";

export interface IconsHttpEnv extends CommunityEnv, ExcalidrawPublishEnv {
	readonly ASSETS: IconAssetsBinding;
	readonly TELEMETRY_SPANS?: TelemetryPipeline;
}
class IconsHttpRequest extends Context.Service<
	IconsHttpRequest,
	{
		readonly target: TelemetryExportTarget;
		readonly requestId: string;
		readonly runId: string;
		readonly rayId?: string;
		/** Pack publishing is same-origin; every other Icons API is public. */
		readonly crossOrigin: boolean;
	}
>()("sketchi/IconsHttpRequest") {}

// Capture protocol/correlation metadata, never client addresses or arbitrary forwarded headers.
const telemetryRequestHeaders: readonly string[] = [
	"accept",
	"accept-encoding",
	"accept-language",
	"content-type",
	"content-length",
	"user-agent",
	"origin",
	"cf-ray",
	"traceparent",
	"tracestate",
	"x-sketchi-client",
];
// A 5xx span exports its request, headers included; redact every header outside the list.
const unlistedHeader = new RegExp(`^(?!(?:${Array.join(telemetryRequestHeaders, "|")})$)`, "u");

const responsePolicy = HttpRouter.middleware(
	(effect) =>
		Effect.gen(function* () {
			const request = yield* IconsHttpRequest;
			const response = yield* effect;
			return response.pipe(
				HttpServerResponse.setHeaders({
					...(response.status === 500 || !request.crossOrigin ? {} : ICONS_CORS_HEADERS),
					"x-sketchi-run-id": request.runId,
					"x-sketchi-request-id": request.requestId,
				}),
			);
		}),
	{ global: true },
);
const publicApi = HttpApi.make("IconsHttpApi")
	.addHttpApi(CommunityHttpApi)
	.addHttpApi(IconCatalogHttpApi);
const preflight = HttpServerResponse.empty({ status: 204, headers: ICONS_CORS_HEADERS });

/** Pure module-time composition. Bindings and the export target arrive on each request. */
export function makeIconsHttpHandler(options: { readonly sink?: TelemetrySpanSink } = {}) {
	const routes = Layer.mergeAll(
		HttpApiBuilder.layer(CommunityHttpApi).pipe(Layer.provide(CommunityHttpHandlers)),
		HttpApiBuilder.layer(IconCatalogHttpApi).pipe(Layer.provide(IconCatalogHttpHandlers)),
		HttpApiBuilder.layer(PackPublicationApi).pipe(Layer.provide(PackPublicationHttpHandlers)),
	);
	const app = Layer.mergeAll(
		routes,
		responsePolicy,
		HttpRouter.add(
			"GET",
			"/api/openapi.json",
			Effect.succeed(HttpServerResponse.jsonUnsafe(OpenApi.fromApi(publicApi))),
		),
		HttpRouter.add("OPTIONS", "/api/icons", Effect.succeed(preflight)),
		HttpRouter.add("OPTIONS", "/api/icons/:slug", Effect.succeed(preflight)),
		HttpRouter.add("OPTIONS", "/api/community", Effect.succeed(preflight)),
		HttpRouter.add("OPTIONS", "/api/community/:slug", Effect.succeed(preflight)),
	).pipe(
		Layer.provide(HttpServer.layerServices),
		Layer.provideMerge(
			Layer.mergeAll(
				Layer.succeed(HttpMiddleware.SpanNameGenerator, () => "icons.http"),
				Layer.succeed(
					HttpMiddleware.TracerHeaderFilter,
					(name, phase) => phase === "request" && Array.contains(telemetryRequestHeaders, name),
				),
				Layer.succeed(Headers.CurrentRedactedNames, [unlistedHeader]),
			),
		),
		Layer.provideMerge(
			makeWorkersTelemetryLayer({ resource: { serviceName: "sketchi-icons" }, ...options }),
		),
		Layer.provideMerge(Layer.succeed(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync"))),
	);
	const runtime = HttpRouter.toWebHandler(app, {
		disableLogger: true,
		// Runs inside the server span upstream names icons.http, which roots the request's export.
		middleware: (effect) =>
			Effect.gen(function* () {
				const request = yield* IconsHttpRequest;
				yield* Effect.annotateCurrentSpan({
					"sketchi.request_id": request.requestId,
					"sketchi.run_id": request.runId,
					...(request.rayId ? { "cf.ray_id": request.rayId } : {}),
				});
				return yield* effect.pipe(
					Effect.tap((response) =>
						Effect.annotateCurrentSpan({
							// A plain copy: the request-header allowlist would redact Headers on export.
							"http.response.headers": { ...response.headers },
							...(response.body._tag === "Uint8Array"
								? { [SpanContent.httpResponseBody]: new TextDecoder().decode(response.body.body) }
								: {}),
						}),
					),
					withTelemetryExport(request.target),
					(program) =>
						withTelemetryCorrelation(program, {
							requestId: request.requestId,
							runId: request.runId,
							...(request.rayId ? { rayId: request.rayId } : {}),
						}),
				);
			}),
	});
	return {
		dispose: runtime.dispose,
		fetch(
			request: Request,
			env: IconsHttpEnv,
			execution: { readonly waitUntil: (promise: Promise<unknown>) => void },
		) {
			const scope = Scope.makeUnsafe();
			const requestId = `req_${String.replaceAll("-", "")(SecureRandom.uuidV4Unsafe())}`;
			const runId = `run_${String.replaceAll("-", "")(SecureRandom.uuidV4Unsafe())}`;
			const rayId = request.headers.get("cf-ray");
			const url = new URL(request.url);
			const origin = url.origin;
			const response = runtime.handler(
				request,
				Context.make(CommunityHttpRequest, { env, origin }).pipe(
					Context.add(PublicationRequest, { env, origin }),
					Context.add(IconSource, { origin, assets: env.ASSETS }),
					Context.add(IconsHttpRequest, {
						target: { pipeline: env.TELEMETRY_SPANS, scope },
						requestId,
						runId,
						...(rayId ? { rayId } : {}),
						crossOrigin: !String.startsWith("/api/packs/")(url.pathname),
					}),
				),
			);
			// The response is complete once the handler returns; closing the scope sends its spans.
			const end = () => Effect.runPromise(Scope.close(scope, Exit.void));
			execution.waitUntil(response.then(end, end));
			return response;
		},
	};
}
