import { env, waitUntil } from "cloudflare:workers";
import { Context, Layer, Scheduler, String } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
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
		Layer.merge(packShelfRoute),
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
	return (request: Request) => handler(request, Context.empty());
}
