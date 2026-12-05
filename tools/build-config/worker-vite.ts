import cloudflare, { type CloudflareVitePluginOptions } from "@alchemy.run/cloudflare-runtime/vite";

import { workerProjectConfig } from "./workers";

const repoRoot = new URL("../../", import.meta.url);

/**
 * The Worker build settings for an app: entry and compatibility, as the Alchemy stack deploys
 * them. A relative entry is made absolute, because the plugin resolves it from the process's
 * working directory.
 */
export function workerBuildOptions(project: string) {
	const { main, compatibility, projectRoot } = workerProjectConfig(project);
	return {
		main: main.startsWith("./") ? new URL(`${projectRoot}/${main}`, repoRoot).pathname : main,
		compatibilityDate: compatibility.date,
		compatibilityFlags: compatibility.flags,
	} satisfies CloudflareVitePluginOptions;
}

/**
 * Alchemy's Cloudflare plugin for a standalone `vite build`, which writes the Worker to the app's
 * `dist/`. Alchemy injects the same plugin, with the stack's bindings, when it builds or serves
 * the app (`pnpm nx dev`, `infra:deploy`), so the config adds none then.
 */
export function workerVitePlugin(project: string) {
	// @effect-diagnostics-next-line processEnv:off -- Vite configs load synchronously, outside Effect.
	return process.env["ALCHEMY_CLOUDFLARE_VITE_INJECTED"] === "1"
		? null
		: cloudflare(workerBuildOptions(project));
}

/** Each app's own Vite dependency cache, so apps don't invalidate each other's. */
export function viteCacheDir(project: string): string {
	return new URL(`node_modules/.vite/apps/${project}`, repoRoot).pathname;
}
