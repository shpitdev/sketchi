import { registerDrawingFonts } from "@sketchi/editor-surface/scene-editor";
import { Effect, Layer } from "effect";
import { BrowserHost } from "effect/ui/html";

import { Workspace } from "./workspace/workspace";

registerDrawingFonts();
const host = document.getElementById("workspace")!;
host.replaceChildren();
Effect.runFork(
	Layer.launch(
		BrowserHost.mount(Workspace, {}, host, {
			fallback: (_failure, h) =>
				h.p
					.class("workspace-stopped")
					.attr("role", "alert")
					.children("The editor stopped working. Reload the page to start again."),
			head: false,
		}),
	),
);
