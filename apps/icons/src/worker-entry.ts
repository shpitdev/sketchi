import { String } from "effect";

import { makePageServer } from "./app/page-server";
import { type IconsHttpEnv, makeIconsHttpHandler } from "./http.server";

import { handleIconMcpRequest, type IconsMcpEnv } from "./features/mcp/mcp.server";

export { ClientRateLimit } from "@sketchi/community-icons/client-limit-object";

const api = makeIconsHttpHandler();
const servePage = makePageServer(api);

export default {
	fetch(
		request: Request,
		env: IconsHttpEnv & IconsMcpEnv,
		execution: { readonly waitUntil: (promise: Promise<unknown>) => void },
	) {
		const path = new URL(request.url).pathname;
		if (path === "/mcp")
			return handleIconMcpRequest(request, env, (promise) => execution.waitUntil(promise));
		return path === "/api/icons" ||
			String.startsWith("/api/icons/")(path) ||
			path === "/api/community" ||
			String.startsWith("/api/community/")(path) ||
			String.startsWith("/api/packs/")(path) ||
			path === "/api/openapi.json"
			? api.fetch(request, env, execution)
			: servePage(request);
	},
};
