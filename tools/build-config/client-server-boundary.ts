import type { Plugin } from "vite";

import { workerProjectConfig } from "./workers";

export function serverModuleIds(moduleIds: readonly string[], projectId: string) {
	const sourceRoot = `/${workerProjectConfig(projectId).projectRoot}/src/`;
	return moduleIds
		.map((moduleId) => moduleId.replaceAll("\\", "/"))
		.filter((moduleId) => {
			const sourceStart = moduleId.indexOf(sourceRoot);
			if (sourceStart === -1) return false;
			const sourcePath = moduleId.slice(sourceStart + sourceRoot.length);
			return sourcePath.startsWith("server/") || /^features\/.*\.server\./.test(sourcePath);
		});
}

export function clientServerBoundary(projectId: string): Plugin {
	return {
		name: "sketchi:client-server-boundary",
		apply: "build",
		applyToEnvironment: (environment) => environment.name === "client",
		generateBundle(_options, bundle) {
			const leaked = serverModuleIds(
				Object.values(bundle).flatMap((output) =>
					output.type === "chunk" ? Object.keys(output.modules) : [],
				),
				projectId,
			);
			if (leaked.length > 0) {
				this.error(`${projectId} server modules entered the client bundle:\n${leaked.join("\n")}`);
			}
		},
	};
}
