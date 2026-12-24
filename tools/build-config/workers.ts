const SERVER_ENTRY = "@tanstack/react-start/server-entry";

const OBJECT_FLAGS = ["enable_request_signal", "durable_object_io_tasks_prevent_eviction"] as const;

const COMPATIBILITY_DATE = "2026-06-06";

/** Vite configs read this synchronously, so it throws instead of returning Effects. */
const workerProjects = {
	editor: {
		workerName: "sketchi-excalidraw",
		devPort: 6202,
		main: "./src/worker-entry.ts",
		flags: [],
		assets: { notFoundHandling: "404-page" },
	},
	icons: {
		workerName: "sketchi-icons",
		devPort: 6203,
		main: "./src/worker-entry.ts",
		flags: OBJECT_FLAGS,
	},
	studio: {
		workerName: "sketchi-studio",
		devPort: 6210,
		main: "./src/worker-entry.ts",
		flags: OBJECT_FLAGS,
	},
	web: { workerName: "sketchi-web", devPort: 6201, main: SERVER_ENTRY, flags: [] },
} as const;

export type WorkerProjectId = keyof typeof workerProjects;

export const workerProjectIds = Object.freeze(Object.keys(workerProjects) as WorkerProjectId[]);

export interface WorkerProject {
	readonly projectId: WorkerProjectId;
	readonly projectRoot: string;
	readonly workerName: string;
	readonly devPort: number;
	readonly main: string;
	readonly compatibility: { readonly date: string; readonly flags: string[] };
	readonly assets?: { readonly notFoundHandling: "404-page" };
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
	const { flags, ...config } = workerProjects[projectId];
	return {
		projectId,
		projectRoot: `apps/${projectId}`,
		...config,
		compatibility: {
			date: COMPATIBILITY_DATE,
			// Alchemy adds `new_module_registry` unless told otherwise; production was first deployed
			// on the legacy registry, so the apps keep it.
			flags: ["nodejs_compat", "legacy_module_registry", ...flags],
		},
	};
}
