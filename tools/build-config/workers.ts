/**
 * TanStack Start's Worker entry, which wraps `src/server.tsx` in a `{ fetch }` module. Without it
 * Alchemy deploys `src/server.tsx` itself, whose default export is a bare handler function that
 * Cloudflare rejects at startup.
 */
const SERVER_ENTRY = "@tanstack/react-start/server-entry";

/** Durable Objects keep running while they wait on I/O, and see client disconnects. */
const OBJECT_FLAGS = ["enable_request_signal", "durable_object_io_tasks_prevent_eviction"] as const;

const COMPATIBILITY_DATE = "2026-06-06";

/**
 * The deployed Worker apps: each Nx project id resolves to one durable Worker identity, the port
 * `pnpm nx dev` serves it on, and the Worker build settings the Alchemy stack and a standalone
 * `vite build` share. Vite configs read this synchronously, so it throws instead of returning
 * Effects.
 */
const workerProjects = {
	editor: { workerName: "sketchi-excalidraw", devPort: 6202, main: SERVER_ENTRY, flags: [] },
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
	/** The local port `pnpm nx dev` serves the app on. */
	readonly devPort: number;
	/** The Worker entry: a path relative to the app, or a package export. */
	readonly main: string;
	readonly compatibility: { readonly date: string; readonly flags: string[] };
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
