import { Effect, String as Str } from "effect";

import handler from "@tanstack/react-start/server-entry";

export { CodeModePngRenderer } from "./features/render/png-renderer-object.server";
export { IconDrawBudget } from "./features/icons/budget-object.server";
export { ClientRateLimit } from "@sketchi/community-icons/client-limit-object";

import { handleSketchiMcpRequest } from "./features/mcp/mcp.server";
import type { StudioRequestBoundary } from "./server/runtime.server";
import type { StudioEnv } from "./server/studio-env.server";

/**
 * Studio's HTTP API: chat, projects, and the diagrams and icon-draw API. Each request runs in its
 * own Studio request context; a path or method no route serves answers 404.
 */
async function serveApi(pathname: string, boundary: StudioRequestBoundary): Promise<Response> {
	const { request } = boundary;
	const { runStudioEffect } = await import("./server/runtime.server");
	if (pathname === "/api/studio/chat" && request.method === "POST") {
		const { handleStudioAgentRequest } = await import("./features/chat/agent.server");
		// No router serves chat, so its route is recorded here.
		return runStudioEffect(
			Effect.andThen(
				Effect.annotateCurrentSpan("http.route", "/api/studio/chat"),
				handleStudioAgentRequest(request),
			),
			boundary,
		);
	}
	if (Str.startsWith("/api/studio/")(pathname)) {
		const { serveStudioProjects } = await import("./features/projects/host.server");
		return runStudioEffect(serveStudioProjects(request), boundary);
	}
	const { serveDiagramsApi } = await import("./features/build/http.server");
	return runStudioEffect(serveDiagramsApi(request), boundary);
}

export default {
	fetch(
		request: Request,
		env: StudioEnv,
		execution: { readonly waitUntil: (promise: Promise<unknown>) => void },
	) {
		const { pathname } = new URL(request.url);
		const waitUntil = (promise: Promise<unknown>) => execution.waitUntil(promise);
		if (pathname === "/mcp") return handleSketchiMcpRequest(request, env, waitUntil);
		if (Str.startsWith("/api/v1/")(pathname) || Str.startsWith("/api/studio/")(pathname))
			return serveApi(pathname, { env, request, platform: { waitUntilPromise: waitUntil } });
		return handler.fetch(request);
	},
};
