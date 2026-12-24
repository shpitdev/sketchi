import { Layer, Schema } from "effect";
import { Component, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { DrawingDisplay } from "../features/browser/drawing-display";
import { ExportFeedback } from "../features/browser/export-feedback";
import { CatalogPage } from "../features/catalog/catalog-page";
import { CatalogDrawings, CatalogIcons } from "../features/catalog/catalog-icons";
import { iconExportsLayer } from "../features/catalog/icon-exports";
import { communityIconsLayer } from "../features/community/community-icons";
import { PackShelf } from "../features/packs/pack-shelf";
import { PackIcons } from "../features/packs/published-packs";
import { SITE_DESCRIPTION, SITE_IMAGE, SITE_TITLE } from "../shared/site";
import { NotFoundPage } from "./not-found-page";
import { pageHead } from "./page-head";
import { PageRoute } from "./page-route";

const PackPage = Component.lazy("PackPage", () =>
	import("../features/packs/pack-page").then((module) => module.PackPage),
);
const CommunityPage = Component.lazy("CommunityPage", () =>
	import("../features/community/community-page").then((module) => module.CommunityPage),
);

export const preloadPages = () => Promise.all([PackPage.preload(), CommunityPage.preload()]);

const communityProps = (route: Extract<PageRoute, { _tag: "Community" | "CommunityIcon" }>) => ({
	linkedSlug: route._tag === "CommunityIcon" ? `community/${route.params.slug}` : null,
	path: PageRoute.printPath(route),
});

const IconsAppMessage = UiSchema.TaggedEnum({ ChangedRoute: { route: PageRoute } });

export const IconsApp = Html.component({
	name: "IconsApp",
	props: Schema.Struct({ route: PageRoute }),
	model: Schema.Struct({ route: PageRoute }),
	message: IconsAppMessage,
	children: ({ model }) => ({
		// Bound here, the catalog keeps its search and selection while another page is open.
		catalog: Component.child(CatalogPage, {
			key: "catalog",
			props: { isShown: model.route._tag === "Catalog" },
		}),
	}),
})
	.make({
		init: ($) => ({ route: $.props.route }),
		update: { ChangedRoute: (_, { route }) => ({ route }) },
		subscriptions: ({ model }) => [
			Router.subscription(PageRoute, model.route, (route) =>
				IconsAppMessage.ChangedRoute({ route }),
			),
			Router.prefetch(PageRoute, {
				Catalog: () => [Router.page(PackShelf)],
				Pack: ({ params }) => [Router.page(PackPage, { id: params.id })],
				Community: (route) => [Router.page(CommunityPage, communityProps(route))],
				CommunityIcon: (route) => [Router.page(CommunityPage, communityProps(route))],
				NotFound: () => [],
			}),
		],
		head: () =>
			pageHead({
				title: SITE_TITLE,
				description: SITE_DESCRIPTION,
				path: "/",
				image: SITE_IMAGE,
			}),
		view: (h, { route }) =>
			PageRoute.match(route, {
				Catalog: () => h.children.catalog(),
				Pack: ({ params }) =>
					PackPage(h, { key: PageRoute.printPath(route), props: { id: params.id } }),
				Community: (route) =>
					CommunityPage(h, { key: PageRoute.printPath(route), props: communityProps(route) }),
				CommunityIcon: (route) =>
					CommunityPage(h, { key: PageRoute.printPath(route), props: communityProps(route) }),
				NotFound: () => NotFoundPage(h),
			}),
	})
	.pipe(
		Component.provide([
			DrawingDisplay,
			ExportFeedback,
			Layer.mergeAll(
				CatalogDrawings.layer,
				CatalogIcons.layer,
				PackIcons.layer,
				communityIconsLayer,
				iconExportsLayer,
			),
		]),
	);
