import "@tanstack/react-start/server-only";

import { serveStatelessMcp } from "@sketchi/cloudflare/mcp-http";
import { ArtifactStorage, BuildRuntimeEnvironment } from "@sketchi/diagrams/build";
import { Context, Effect, Layer } from "effect";
import { McpServer } from "effect/ai";
import type { StudioEnv } from "../../server/studio-env.server";
import { StudioBindings, StudioRequestMetadata } from "../../server/context.server";
import { studioRequestMetadata } from "../../server/correlation.server";
import { StudioBuildRequestLive } from "../build/capabilities.server";
import { StudioCodeModeUsage, StudioCodeModeUsageLive } from "../build/usage-events.server";
import { captureUsageOnDelivery } from "./delivery-usage.server";
import { SKETCHI_CODE_MODE_VERSION } from "./mcp-docs.server";
import { CodeModeSandbox, CodeModeSandboxLive } from "./sandbox.server";
import { SketchiToolkit, SketchiToolHandlers } from "./toolkit.server";

const toolCapabilities = McpServer.middleware<{
	provides: ArtifactStorage | BuildRuntimeEnvironment | StudioCodeModeUsage | CodeModeSandbox;
}>()((effect) =>
	// @effect-diagnostics-next-line strictEffectProvide:off -- MCP request boundary assembles concrete tool capabilities in this call scope.
	Effect.provide(
		captureUsageOnDelivery(effect),
		Layer.mergeAll(StudioBuildRequestLive, StudioCodeModeUsageLive, CodeModeSandboxLive),
	),
);

const StudioMcpRegistrations = McpServer.toolkit(SketchiToolkit).pipe(
	Layer.provide(SketchiToolHandlers),
	Layer.provide(toolCapabilities.layer),
);

const studioMcpHost = (env: StudioEnv) => ({
	name: "sketchi-code-mode",
	version: SKETCHI_CODE_MODE_VERSION,
	serviceName: "sketchi-studio",
	spanName: "studio.mcp",
	recordResponseOnSpan: true,
	registrations: StudioMcpRegistrations,
	pipeline: env.TELEMETRY_SPANS,
	context: (request: Request) => {
		const metadata = studioRequestMetadata(request);
		const { attemptId, runId, traceId } = metadata;
		return {
			services: Context.make(StudioBindings, env).pipe(
				Context.add(StudioRequestMetadata, metadata),
			),
			correlation: { attemptId, runId, traceId },
		};
	},
});

export const handleSketchiMcpRequest = (
	request: Request,
	env: StudioEnv,
	waitUntil: (promise: Promise<unknown>) => void,
) =>
	Effect.runPromise(serveStatelessMcp(request, studioMcpHost(env), waitUntil), {
		signal: request.signal,
	});
