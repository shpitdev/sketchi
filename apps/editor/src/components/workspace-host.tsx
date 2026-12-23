import { Effect, Fiber, Layer } from "effect";
import { BrowserHost } from "effect/ui/html";

import { Workspace } from "../workspace/workspace";

/** Gives the Effect UI workspace an element of its own, for as long as React keeps this one. */
function hostWorkspace(node: HTMLDivElement) {
	const container = document.createElement("div");
	container.className = "workspace-host";
	node.append(container);
	const running = Effect.runFork(
		Layer.launch(
			BrowserHost.mount(Workspace, {}, container, {
				fallback: (_failure, h) =>
					h.p
						.class("workspace-stopped")
						.attr("role", "alert")
						.children("The editor stopped working. Reload the page to start again."),
				head: false,
			}),
		),
	);
	return () => {
		Effect.runFork(Fiber.interrupt(running));
		container.remove();
	};
}

export const WorkspaceHost = () => <div className="workspace-host" ref={hostWorkspace} />;
