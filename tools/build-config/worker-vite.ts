import { local as assetsBinding } from "@alchemy.run/cloudflare-runtime/core/bindings/assets/Assets";
import cloudflare, { type CloudflareVitePluginOptions } from "@alchemy.run/cloudflare-runtime/vite";

import { workerProjectConfig } from "./workers";

const repoRoot = new URL("../../", import.meta.url);

/**
 * The plugin resolves a relative entry from the process's working directory, so the entry is made
 * absolute.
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
	const { assets, workerName } = workerProjectConfig(project);
	// @effect-diagnostics-next-line processEnv:off -- Vite configs load synchronously, outside Effect.
	return process.env["ALCHEMY_CLOUDFLARE_VITE_INJECTED"] === "1"
		? null
		: cloudflare({
				...workerBuildOptions(project),
				...(assets
					? { worker: { name: workerName, bindings: [assetsBinding("ASSETS")], assets } }
					: {}),
			});
}

/** Each app's own Vite dependency cache, so apps don't invalidate each other's. */
export function viteCacheDir(project: string): string {
	return new URL(`node_modules/.vite/apps/${project}`, repoRoot).pathname;
}
