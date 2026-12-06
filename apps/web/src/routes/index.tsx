import { createFileRoute, getRouteApi } from "@tanstack/react-router";

import { MarketingHome } from "../components/marketing-home";
import { pageMeta, SITE_DESCRIPTION } from "../lib/site-meta";

const rootRoute = getRouteApi("__root__");

export const Route = createFileRoute("/")({
	head: () =>
		pageMeta({
			title: "Sketchi: Excalidraw diagrams from a description",
			description: SITE_DESCRIPTION,
			path: "/",
		}),
	component: HomeRoute,
});

function HomeRoute() {
	const surfaceUrls = rootRoute.useLoaderData();

	return <MarketingHome surfaceUrls={surfaceUrls} />;
}
