/**
 * The deployed Worker apps: each Nx project id resolves to one durable Worker identity and its
 * build paths. Vite configs read this synchronously, so it throws instead of returning Effects.
 */
const workerProjects = {
	editor: {
		buildOutputPath: "dist/apps/editor",
		projectRoot: "apps/editor",
		workerName: "sketchi-excalidraw",
		wranglerInputConfigPath: "apps/editor/wrangler.jsonc",
	},
	icons: {
		buildOutputPath: "dist/apps/icons",
		projectRoot: "apps/icons",
		workerName: "sketchi-icons",
		wranglerInputConfigPath: "apps/icons/wrangler.jsonc",
	},
	studio: {
		buildOutputPath: "dist/apps/studio",
		projectRoot: "apps/studio",
		workerName: "sketchi-studio",
		wranglerInputConfigPath: "apps/studio/wrangler.jsonc",
	},
	web: {
		buildOutputPath: "dist/apps/web",
		projectRoot: "apps/web",
		workerName: "sketchi-web",
		wranglerInputConfigPath: "apps/web/wrangler.jsonc",
	},
} as const;

export type WorkerProjectId = keyof typeof workerProjects;

export const workerProjectIds = Object.freeze(Object.keys(workerProjects) as WorkerProjectId[]);

export interface WorkerProject {
	readonly projectId: WorkerProjectId;
	readonly buildOutputPath: string;
	readonly projectRoot: string;
	readonly workerName: string;
	readonly wranglerInputConfigPath: string;
	readonly serverOutputPath: string;
	readonly generatedWranglerConfigPath: string;
}

export function isWorkerProjectId(value: string): value is WorkerProjectId {
	return Object.hasOwn(workerProjects, value);
}

export function workerProjectConfig(project: string | undefined): WorkerProject {
	const projectId = project?.trim() ?? "";
	const expected = `Expected one of ${workerProjectIds.join(", ")}.`;
	if (!projectId) throw new Error(`Worker project selection is required. ${expected}`);
	if (!isWorkerProjectId(projectId)) {
		throw new Error(`Unknown Worker project "${projectId}". ${expected}`);
	}
	const config = workerProjects[projectId];
	const serverOutputPath = `${config.buildOutputPath}/server`;
	return {
		projectId,
		...config,
		serverOutputPath,
		generatedWranglerConfigPath: `${serverOutputPath}/wrangler.json`,
	};
}
