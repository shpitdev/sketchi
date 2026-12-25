import { Context, Effect, Layer, Option, Result, Scheduler } from "effect";
import { FetchHttpClient, HttpRouter, HttpServer, HttpServerResponse } from "effect/http";
import { HtmlServer } from "effect/ui/html";
import { layerHttp } from "effect/ui/html/HtmlServerHttp";
import template from "virtual:page-template";

import { PageRoute } from "./page-route";
import { StudioApp } from "./studio-app";

const nameCharset = HttpRouter.middleware(
	(answer) =>
		Effect.map(answer, (response) =>
			response.headers["content-type"] === "text/html"
				? HttpServerResponse.setHeader(response, "content-type", "text/html; charset=utf-8")
				: response,
		),
	{ global: true },
);

const { handler } = HttpRouter.toWebHandler(
	layerHttp(StudioApp, {
		routes: PageRoute,
		document: (rendered) => HtmlServer.document(template, rendered),
	}).pipe(
		Layer.merge(nameCharset),
		Layer.provide(FetchHttpClient.layer),
		Layer.provideMerge(HttpServer.layerServices),
		Layer.provideMerge(Layer.succeed(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync"))),
	),
	{ disableLogger: true },
);

const canDecode = (path: string) => Result.isSuccess(Result.try(() => decodeURI(path)));

// The catch-all route resolves every address.
const resolvePage = (path: string) => Option.getOrThrow(PageRoute.resolve(path));

/** Page names work in any letter case. An id between them keeps its own. */
const withPageNamesInLowerCase = (path: string) =>
	path.replace(/^\/[^/]+|(?<=^\/[^/]+\/[^/]+)\/edit(?=\/?$)/giu, (name) => name.toLowerCase());

/**
 * Where a page lives, when it was asked for with stray slashes or in another letter case. The
 * browser matches addresses exactly, so it could not take over a page served at any other.
 */
function movedTo(path: string): string | null {
	const asked = resolvePage(path);
	const recased = resolvePage(withPageNamesInLowerCase(path));
	const isMiscased = asked.notFound && !recased.notFound;
	if (!asked.redirected && !isMiscased) return null;
	return PageRoute.printPath((isMiscased ? recased : asked).route);
}

export function servePage(request: Request): Response | Promise<Response> {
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
}
