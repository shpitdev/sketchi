import { createFileRoute } from "@tanstack/react-router";

import { IconLibrary } from "../features/catalog/icon-library";
import { getPackShelf } from "../features/packs/shelf";

export const Route = createFileRoute("/")({
	// The packs render with the page; without their index the icons still work.
	loader: () => getPackShelf().catch(() => undefined),
	component: HomeRoute,
});

function HomeRoute() {
	const shelf = Route.useLoaderData();
	return <IconLibrary {...(shelf ? { packs: shelf } : {})} />;
}
