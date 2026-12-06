import { createFileRoute, getRouteApi } from "@tanstack/react-router";

import { DocsView } from "../components/docs-view";
import { SiteShell } from "../components/site-shell";
import { pageMeta } from "../lib/site-meta";

const rootRoute = getRouteApi("__root__");

export const Route = createFileRoute("/docs")({
	head: () =>
		pageMeta({
			title: "Docs – Sketchi",
			description:
				"Make diagrams with Sketchi in the browser playground, from a coding agent, or with the sketchi command-line tool.",
			path: "/docs",
		}),
	component: DocsRoute,
});

function DocsRoute() {
	const surfaceUrls = rootRoute.useLoaderData();
	return (
		<SiteShell activePath="/docs" surfaceUrls={surfaceUrls}>
			<DocsView surfaceUrls={surfaceUrls} />
		</SiteShell>
	);
}
