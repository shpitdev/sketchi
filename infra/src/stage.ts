import { workerProjectConfig, type WorkerProjectId } from "../../tools/build-config/workers";

export const PRODUCTION_STAGE = "production";

export const isProduction = (stage: string) => stage === PRODUCTION_STAGE;

export const PREVIEW_DATA_STAGE = "preview";

export const STAGING_STAGE = "staging";

const LONG_LIVED_STAGES = [PRODUCTION_STAGE, PREVIEW_DATA_STAGE, STAGING_STAGE];

export const pullRequestNumber = (stage: string) => /^pr-([1-9][0-9]*)$/.exec(stage)?.[1];

// These stages hold a Worker Preview of each production Worker, not Workers of their own.
export const deploysWorkerPreviews = (stage: string) =>
	stage === STAGING_STAGE || pullRequestNumber(stage) !== undefined;

export const stageRefusal = (stage: string, allowProduction: boolean, dev: boolean) => {
	if (dev && LONG_LIVED_STAGES.includes(stage)) {
		return `\`alchemy dev\` never runs on the "${stage}" stage; use your own (the default is dev_<user>).`;
	}
	// A stage that differs from these only by case would get unprotected copies of their resources.
	for (const reserved of LONG_LIVED_STAGES) {
		if (stage !== reserved && stage.toLowerCase() === reserved) {
			return `Stage "${stage}" differs from "${reserved}" only by case; use "${reserved}" or another name.`;
		}
	}
	if (isProduction(stage) && !allowProduction) {
		return `The "${PRODUCTION_STAGE}" stage deploys from the app-production-deploy workflow. Set SKETCHI_ALLOW_PRODUCTION=1 to run it anywhere else.`;
	}
	return undefined;
};

export const stageName = (stage: string, base: string) =>
	isProduction(stage) ? base : `${base}-${stage}`;

export const workerName = (stage: string, project: WorkerProjectId) =>
	stageName(stage, workerProjectConfig(project).workerName);

const productionDomains: Partial<
	Record<WorkerProjectId, { readonly name: string; readonly aliases?: readonly string[] }>
> = {
	icons: { name: "icons.sketchi.app" },
	studio: { name: "playground.sketchi.app" },
	web: { name: "sketchi.app", aliases: ["www.sketchi.app"] },
};

// Alchemy leaves a domain attached when the prop is merely omitted, so `null` is what detaches one.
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
