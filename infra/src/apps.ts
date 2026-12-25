import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Output from "alchemy/Output";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { workerProjectConfig, type WorkerProjectId } from "../../tools/build-config/workers";
import type { AppData } from "./data";
import {
	deploysWorkerPreviews,
	isProduction,
	PRODUCTION_STAGE,
	pullRequestNumber,
	workerDomain,
	workerName,
} from "./stage";

// Relative to `infra/`, where every `infra:*` target runs. Alchemy stores and compares it as a
// Worker prop, so an absolute path would make a deploy from another checkout, such as CI's,
// re-upload every Worker.
const appRoot = (project: WorkerProjectId) => `../apps/${project}`;

// Alchemy uploads an app when its folder or a package its JavaScript imports changes. Editor and
// Icons read these another way: the diagram engine in the build that renders the samples, the theme
// through CSS, the card package through `sync-catalog-assets`.
const extraUploadTriggers: Partial<Record<WorkerProjectId, readonly string[]>> = {
	editor: ["../../packages/diagrams/src/**"],
	icons: ["../../packages/editor-surface/src/theme.css", "../../packages/social-card/src/**"],
	studio: ["../../tools/build-config/client-server-boundary.ts"],
};

// A Worker Preview may not set a name, domains or workers.dev; its production parent keeps them.
const workerPlacement = (stage: string, project: WorkerProjectId, hostnames?: string) => {
	if (deploysWorkerPreviews(stage)) {
		const pr = pullRequestNumber(stage);
		const message = pr ? `PR #${pr}` : "main";
		return { preview: { of: workerName(PRODUCTION_STAGE, project), message } };
	}
	return {
		name: workerName(stage, project),
		workersDev: true,
		domain: workerDomain(stage, project, hostnames),
	};
};

// Deployed stages leave `dev` out, so their Worker props stay as deployed.
const appProps = (input: AppsInput, project: WorkerProjectId, hostnames?: string) => {
	const { assets, main, compatibility, devPort } = workerProjectConfig(project);
	return {
		rootDir: appRoot(project),
		main,
		memo: {
			include: [
				"**/*",
				"../../tsconfig.base.json",
				"../../tools/build-config/!(client-server-boundary).ts",
				...(extraUploadTriggers[project] ?? []),
			],
			// Setting `include` turns this off.
			lockfile: true,
		},
		...(assets ? { assets } : {}),
		...workerPlacement(input.stage, project, hostnames),
		compatibility,
		observability: { enabled: true },
		...(input.dev ? { dev: { host: "127.0.0.1", port: devPort, strictPort: true } } : {}),
	};
};

const devOverrides = Effect.fn("infra.devOverrides")(function* (
	dev: boolean,
	names: readonly string[],
) {
	const overrides: Record<string, string> = {};
	if (!dev) return overrides;
	for (const name of names) {
		const value = yield* Config.String(name).pipe(Config.option);
		if (Option.isSome(value)) overrides[name] = value.value;
	}
	return overrides;
});

export interface AppsInput {
	readonly stage: string;
	readonly dev: boolean;
	readonly data: AppData;
	readonly webHostnames?: string | undefined;
}

export const Apps = Effect.fn("infra.apps")(function* (input: AppsInput) {
	const { stage } = input;
	const { communityIcons, artifacts, spans } = input.data;

	const editor = yield* Cloudflare.Website.Vite("Editor", appProps(input, "editor"));

	const icons = yield* Cloudflare.Website.Vite("Icons", {
		...appProps(input, "icons"),
		env: {
			// Only production opens real submissions to Excalidraw's library collection.
			...(isProduction(stage) ? { EXCALIDRAW_LIBRARY_SUBMIT: "on" } : {}),
			AI: Cloudflare.Workers.AI().pipe(Alchemy.remote()),
			COMMUNITY_ICONS: communityIcons,
			COMMUNITY_CLIENT_LIMIT: Cloudflare.DurableObject("ClientRateLimit"),
			...(spans ? { TELEMETRY_SPANS: spans } : {}),
			...(yield* devOverrides(input.dev, [
				"COMMUNITY_ADMIN_TOKEN",
				"EXCALIDRAW_LIBRARY_SUBMIT",
				"EXCALIDRAW_LIBRARY_BACKEND",
				"EXCALIDRAW_LIBRARY_GITHUB_API",
				"EXCALIDRAW_LIBRARY_RAW_ORIGIN",
			])),
		},
	});

	const studioProps = {
		...appProps(input, "studio"),
		observability: { enabled: true, traces: { enabled: true, headSamplingRate: 1 } },
		env: {
			// Each icon draw costs about $0.015.
			SKETCHI_ICON_DAILY_DRAWS: isProduction(stage) ? "300" : "100",
			AI: Cloudflare.Workers.AI().pipe(Alchemy.remote()),
			BROWSER: Cloudflare.Browser().pipe(Alchemy.remote()),
			LOADER: Cloudflare.WorkerLoader(),
			CODEMODE_PNG_RENDERER: Cloudflare.DurableObject("CodeModePngRenderer"),
			ICON_DRAW_BUDGET: Cloudflare.DurableObject("IconDrawBudget"),
			ICON_DRAW_CLIENT_LIMIT: Cloudflare.DurableObject("ClientRateLimit"),
			SKETCHI_ARTIFACTS: artifacts,
			COMMUNITY_ICONS: communityIcons,
			...(spans ? { TELEMETRY_SPANS: spans } : {}),
		},
	};
	const studio = yield* Cloudflare.Website.Vite("Studio", studioProps);

	const web = yield* Cloudflare.Website.Vite("Web", {
		...appProps(input, "web", input.webHostnames),
		env: {
			...(deploysWorkerPreviews(stage)
				? {
						SKETCHI_ICONS_URL: Output.map(icons.url, (url) => url ?? ""),
						SKETCHI_PLAYGROUND_URL: Output.map(studio.url, (url) => url ?? ""),
					}
				: {}),
			...(yield* devOverrides(input.dev, ["SKETCHI_ICONS_URL", "SKETCHI_PLAYGROUND_URL"])),
		},
	});

	return { web, editor, icons, studio };
});
