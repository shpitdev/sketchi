import { workerProjectConfig, type WorkerProjectId } from "../../tools/build-config/workers";

/**
 * The stage that owns Sketchi's production names and domains. Every other stage gets its own
 * resources, suffixed with the stage, and serves on workers.dev only.
 */
export const PRODUCTION_STAGE = "production";

export const isProduction = (stage: string) => stage === PRODUCTION_STAGE;

/** A hyphenated resource name: the production name as is, otherwise suffixed with the stage. */
export const stageName = (stage: string, base: string) =>
	isProduction(stage) ? base : `${base}-${stage}`;

/** The Worker name of an app in this stage. */
export const workerName = (stage: string, project: WorkerProjectId) =>
	stageName(stage, workerProjectConfig(project).workerName);

/** The production custom domains: one canonical hostname, plus aliases that also serve it. */
const productionDomains: Partial<
	Record<WorkerProjectId, { readonly name: string; readonly aliases?: readonly string[] }>
> = {
	icons: { name: "icons.sketchi.app" },
	studio: { name: "playground.sketchi.app" },
	web: { name: "sketchi.app", aliases: ["www.sketchi.app"] },
};

/**
 * An app's custom domains in this stage, always explicit: Alchemy leaves a domain attached when
 * the prop is merely omitted, so `null` is what detaches one. Production gets the approved
 * hostnames; any other stage serves on workers.dev only, unless the caller names a hostname.
 */
export const workerDomain = (stage: string, project: WorkerProjectId, hostname?: string) => {
	const domain = isProduction(stage)
		? productionDomains[project]
		: hostname
			? { name: hostname }
			: undefined;
	if (!domain) return null;
	return {
		name: domain.name,
		zoneName: "sketchi.app",
		...("aliases" in domain && domain.aliases ? { aliases: [...domain.aliases] } : {}),
	};
};
