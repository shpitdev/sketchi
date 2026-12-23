import { createFileRoute } from "@tanstack/react-router";

import { WorkspaceHost } from "../components/workspace-host";

export const Route = createFileRoute("/")({
	component: WorkspaceHost,
});
