import { createFileRoute } from "@tanstack/react-router";

import { ExcalidrawWorkspace } from "../components/excalidraw-workspace";

export const Route = createFileRoute("/")({
	component: ExcalidrawWorkspace,
});
