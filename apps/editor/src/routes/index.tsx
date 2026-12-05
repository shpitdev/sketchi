import { createFileRoute, Link } from "@tanstack/react-router";

import { ExcalidrawWorkspace } from "../components/excalidraw-workspace";
import { SvgIconWorkspace } from "../components/svg-icon-workspace";
import { parseSvgHandoff, validateSvgHandoffSearch } from "../lib/svg-handoff";

export const Route = createFileRoute("/")({
	validateSearch: validateSvgHandoffSearch,
	component: HomeRoute,
});

function HomeRoute() {
	const search = Route.useSearch();
	const handoff = parseSvgHandoff(search);

	if (handoff.kind === "valid") {
		return <SvgIconWorkspace handoff={handoff.handoff} />;
	}
	if (handoff.kind === "invalid") {
		return (
			<main className="svg-handoff-error">
				<div>
					<h1>Workspace import unavailable</h1>
					<span>{handoff.message}</span>
					<Link search={{}} to="/">
						Return to sample workspace
					</Link>
				</div>
			</main>
		);
	}
	return <ExcalidrawWorkspace />;
}
