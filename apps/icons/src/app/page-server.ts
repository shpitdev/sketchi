import { env, waitUntil } from "cloudflare:workers";
import { Context, Effect, Layer, Option, Result, Scheduler, String } from "effect";
import { HttpRouter, HttpServer, HttpServerResponse } from "effect/http";
import { HtmlServer } from "effect/ui/html";
import { layerHttp } from "effect/ui/html/HtmlServerHttp";
import template from "virtual:page-template";

import { catalogIconsServerLayer } from "../features/catalog/catalog-icons.server";
import { findPack } from "../features/packs/packs";
import {
	packShelfRoute,
	publishedPacksServerLayer,
} from "../features/packs/published-packs.server";
import type { makeIconsHttpHandler } from "../http.server";
import { inProcessClient } from "../shared/in-process-client";
import { IconsApp, preloadPages } from "./icons-app";
import { PageRoute } from "./page-route";

// Loaded before any request. Requests that wait on one load all resume inside the request that
// started it, where Workers refuse them their own I/O.
await preloadPages();

const nameCharset = HttpRouter.middleware(
	(answer) =>
		Effect.map(answer, (response) =>
			response.headers["content-type"] === "text/html"
				? HttpServerResponse.setHeader(response, "content-type", "text/html; charset=utf-8")
				: response,
		),
	{ global: true },
);

const canDecode = (path: string) => Result.isSuccess(Result.try(() => decodeURI(path)));

// The catch-all route resolves every address.
const resolvePage = (path: string) => Option.getOrThrow(PageRoute.resolve(path));

/**
 * Where a page lives, when it was asked for with stray slashes or in another letter case. The
 * browser matches addresses exactly, so it could not take over a page served at any other.
 */
function movedTo(path: string): string | null {
	const asked = resolvePage(path);
	const inLowerCase = resolvePage(String.toLowerCase(path));
	const isMiscased = asked.notFound && !inLowerCase.notFound;
	if (!asked.redirected && !isMiscased) return null;
	return PageRoute.printPath((isMiscased ? inLowerCase : asked).route);
}

export function makePageServer(api: ReturnType<typeof makeIconsHttpHandler>) {
	const pages = layerHttp(IconsApp, {
		routes: PageRoute,
		document: (rendered) => HtmlServer.document(template, rendered),
		status: (route) =>
			route._tag === "NotFound" || (route._tag === "Pack" && !findPack(route.params.id))
				? 404
				: 200,
	}).pipe(
		Layer.provide([catalogIconsServerLayer, publishedPacksServerLayer]),
		Layer.merge([packShelfRoute, nameCharset]),
		Layer.provideMerge(
			inProcessClient((request) =>
				String.startsWith("/api/")(new URL(request.url).pathname)
					? api.fetch(request, env, { waitUntil })
					: env.ASSETS.fetch(request),
			),
		),
		Layer.provideMerge(HttpServer.layerServices),
		Layer.provideMerge(Layer.succeed(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync"))),
	);
	const { handler } = HttpRouter.toWebHandler(pages, { disableLogger: true });
	return (request: Request) => {
		const { pathname, search } = new URL(request.url);
		if (!canDecode(pathname)) return new Response(null, { status: 400 });
		const location = movedTo(pathname);
		if (location !== null)
			return new Response(null, { headers: { location: `${location}${search}` }, status: 307 });
		// The router serves pages to GET and HEAD only, but this site answers every method with them.
		const isRead = request.method === "GET" || request.method === "HEAD";
		return handler(
			isRead ? request : new Request(request.url, { headers: request.headers }),
			Context.empty(),
		);
	};
}
