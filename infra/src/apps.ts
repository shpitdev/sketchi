import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Output from "alchemy/Output";
import * as Effect from "effect/Effect";

import type { WorkerProjectId } from "../../tools/build-config/workers";
import type { AppData } from "./data";
import {
	isProduction,
	PRODUCTION_STAGE,
	pullRequestNumber,
	workerDomain,
	workerName,
} from "./stage";

const COMPATIBILITY_DATE = "2026-06-06";
/**
 * The app's Vite root, relative to `infra/`: every `infra:*` target runs there. Alchemy stores and
 * compares it as a Worker prop, so an absolute path would make a deploy from another checkout,
 * such as CI's, re-upload every Worker.
 */
const appRoot = (project: WorkerProjectId) => `../apps/${project}`;

/**
 * Where an app's Worker lives. In a `pr-<n>` stage it is a Worker Preview of the production
 * Worker, named after the stage, at `pr-<n>-<worker>.<subdomain>.workers.dev`; the parent keeps
 * its name, domains and workers.dev settings, which a Preview may not set. Any other stage gets a
 * Worker of its own.
 */
const placement = (stage: string, project: WorkerProjectId, hostname?: string) => {
	const pr = pullRequestNumber(stage);
	if (pr) {
		return { preview: { of: workerName(PRODUCTION_STAGE, project), message: `PR #${pr}` } };
	}
	return {
		name: workerName(stage, project),
		workersDev: true,
		domain: workerDomain(stage, project, hostname),
	};
};

/** What every app shares: its Vite root, Worker, compatibility, logs and domain policy. */
const appProps = (
	stage: string,
	project: WorkerProjectId,
	flags: readonly string[] = [],
	hostname?: string,
) => {
	return {
		rootDir: appRoot(project),
		...placement(stage, project, hostname),
		// Alchemy adds `new_module_registry` unless told otherwise; Wrangler-deployed production
		// runs the legacy registry, so the stack keeps it.
		compatibility: {
			date: COMPATIBILITY_DATE,
			flags: ["nodejs_compat", "legacy_module_registry", ...flags],
		},
		observability: { enabled: true },
	};
};

/**
 * TanStack Start's Worker entry, which wraps `src/server.tsx` in a `{ fetch }` module. Without it
 * Alchemy deploys `src/server.tsx` itself, whose default export is a bare handler function that
 * Cloudflare rejects at startup.
 */
const SERVER_ENTRY = "@tanstack/react-start/server-entry";

/** Durable Objects keep running while they wait on I/O, and see client disconnects. */
const OBJECT_FLAGS = ["enable_request_signal", "durable_object_io_tasks_prevent_eviction"];

export interface AppsInput {
	readonly stage: string;
	readonly data: AppData;
	/** Hostnames (`name[,alias...]`) to attach to the web Worker outside production. */
	readonly webDomain?: string | undefined;
}

export const Apps = Effect.fn("infra.apps")(function* (input: AppsInput) {
	const { stage } = input;
	const { communityIcons, artifacts, spans } = input.data;

	const editor = yield* Cloudflare.Website.Vite("Editor", {
		...appProps(stage, "editor"),
		main: SERVER_ENTRY,
		env: { SKETCHI_APP_SURFACE: "excalidraw" },
	});

	const icons = yield* Cloudflare.Website.Vite("Icons", {
		...appProps(stage, "icons", OBJECT_FLAGS),
		main: "./src/worker-entry.ts",
		env: {
			SKETCHI_APP_SURFACE: "icons",
			// Only production opens real submissions to Excalidraw's library collection.
			...(isProduction(stage) ? { EXCALIDRAW_LIBRARY_SUBMIT: "on" } : {}),
			// Jev moderates community icon names on Workers AI.
			AI: Cloudflare.Workers.AI().pipe(Alchemy.remote()),
			COMMUNITY_ICONS: communityIcons,
			// One object per client IP counts its publishes, an exact limit.
			COMMUNITY_CLIENT_LIMIT: Cloudflare.DurableObject("ClientRateLimit"),
			TELEMETRY_SPANS: spans,
		},
	});

	const studioProps = {
		...appProps(stage, "studio", OBJECT_FLAGS),
		main: "./src/worker-entry.ts",
		observability: { enabled: true, traces: { enabled: true, headSamplingRate: 1 } },
		env: {
			SKETCHI_APP_SURFACE: "studio",
			// Studio's model calls still go through the shared gateway until Sketchi's has keys.
			SKETCHI_AI_GATEWAY_ID: "google-ai-studio",
			SKETCHI_AI_GENERATE_MODEL: "anthropic/claude-haiku-5-5",
			SKETCHI_STUDIO_MODEL: "anthropic/claude-haiku-5-5",
			// Icon draws a day across every client: about $0.015 each.
			SKETCHI_ICON_DAILY_DRAWS: isProduction(stage) ? "300" : "100",
			AI: Cloudflare.Workers.AI().pipe(Alchemy.remote()),
			BROWSER: Cloudflare.Browser().pipe(Alchemy.remote()),
			LOADER: Cloudflare.WorkerLoader(),
			// Holds warm Browser Run pages for Code Mode PNG export between requests.
			CODEMODE_PNG_RENDERER: Cloudflare.DurableObject("CodeModePngRenderer"),
			// Counts icon draws per UTC day, against SKETCHI_ICON_DAILY_DRAWS.
			ICON_DRAW_BUDGET: Cloudflare.DurableObject("IconDrawBudget"),
			// One per client IP: its icon draw requests in the last minute.
			ICON_DRAW_CLIENT_LIMIT: Cloudflare.DurableObject("ClientRateLimit"),
			SKETCHI_ARTIFACTS: artifacts,
			// Community icons the icons app publishes; Studio only reads them.
			COMMUNITY_ICONS: communityIcons,
			TELEMETRY_SPANS: spans,
		},
	};
	const studio = yield* Cloudflare.Website.Vite("Studio", studioProps);

	const web = yield* Cloudflare.Website.Vite("Web", {
		...appProps(stage, "web", [], input.webDomain),
		main: SERVER_ENTRY,
		env: {
			SKETCHI_APP_SURFACE: "web",
			// A PR preview links to its sibling previews; everywhere else, to production.
			...(pullRequestNumber(stage)
				? {
						SKETCHI_ICONS_URL: Output.map(icons.url, (url) => url ?? ""),
						SKETCHI_PLAYGROUND_URL: Output.map(studio.url, (url) => url ?? ""),
					}
				: {}),
		},
	});

	return { web, editor, icons, studio };
});
