import { createServerFn } from "@tanstack/react-start";

import { resolveWebSurfaceUrls } from "./surface-urls";

export const getWebSurfaceUrls = createServerFn({ method: "GET" }).handler(async () => {
	const { env } = await import("cloudflare:workers");

	return resolveWebSurfaceUrls(env);
});
