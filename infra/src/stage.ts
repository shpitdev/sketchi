import { workerProjectConfig, type WorkerProjectId } from "../../tools/build-config/workers";

/**
 * The stage that owns Sketchi's production names and domains. Every other stage gets its own
 * resources, suffixed with the stage, and serves on workers.dev only.
 */
export const PRODUCTION_STAGE = "production";

export const isProduction = (stage: string) => stage === PRODUCTION_STAGE;

/**
 * Why this stage may not run, if it may not. Production deploys from the `app-production-deploy`
 * workflow, which sets `SKETCHI_ALLOW_PRODUCTION=1`; anywhere else, running it takes the same
 * deliberate opt-in. A stage that differs from `production` only by case would get unprotected
 * copies of every resource.
 */
export const stageRefusal = (stage: string, allowProduction: boolean) => {
	if (!isProduction(stage) && stage.toLowerCase() === PRODUCTION_STAGE) {
		return `Stage "${stage}" differs from "${PRODUCTION_STAGE}" only by case; use "${PRODUCTION_STAGE}" or another name.`;
	}
	if (isProduction(stage) && !allowProduction) {
		return `The "${PRODUCTION_STAGE}" stage deploys from the app-production-deploy workflow. Set SKETCHI_ALLOW_PRODUCTION=1 to run it anywhere else.`;
	}
	return undefined;
};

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
 * hostnames; any other stage serves on workers.dev only, unless the caller names hostnames as
 * `name[,alias...]`.
 */
export const workerDomain = (stage: string, project: WorkerProjectId, hostnames?: string) => {
	const [name, ...aliases] = (hostnames ?? "").split(",").map((hostname) => hostname.trim());
	const domain = isProduction(stage)
		? productionDomains[project]
		: name
			? { name, aliases }
			: undefined;
	if (!domain) return null;
	return {
		name: domain.name,
		zoneName: "sketchi.app",
		...(domain.aliases?.length ? { aliases: [...domain.aliases] } : {}),
	};
};
