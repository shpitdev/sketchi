import { Schema } from "effect";
import { Route } from "effect/ui";

export const PageRoute = Route.union({
	Catalog: Route.make("/"),
	Pack: Route.make("/packs/:id", { params: { id: Schema.String } }),
	Community: Route.make("/community"),
	CommunityIcon: Route.make("/community/:slug", { params: { slug: Schema.String } }),
	NotFound: Route.make("/*"),
});
export type PageRoute = typeof PageRoute.Type;
