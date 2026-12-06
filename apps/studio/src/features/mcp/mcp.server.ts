import "@tanstack/react-start/server-only";

import { serveStatelessMcp } from "@sketchi/cloudflare/mcp-http";
import { ArtifactStorage, BuildRuntimeEnvironment } from "@sketchi/diagrams/build";
import { Context, Effect, Layer } from "effect";
import { McpServer } from "effect/ai";
import type { StudioEnv } from "../../server/studio-env.server";
import { StudioBindings, StudioRequestMetadata } from "../../server/context.server";
import { correlationIdHeader, createId } from "../../server/correlation.server";
import { StudioBuildRequestLive } from "../build/capabilities.server";
import { StudioCodeModeUsage, StudioCodeModeUsageLive } from "../build/usage-events.server";
import { SKETCHI_CODE_MODE_VERSION } from "./mcp-docs.server";
import { CodeModeSandbox, CodeModeSandboxLive } from "./sandbox.server";
import { SketchiToolkit, SketchiToolHandlers } from "./toolkit.server";

const toolCapabilities = McpServer.middleware<{
	provides: ArtifactStorage | BuildRuntimeEnvironment | StudioCodeModeUsage | CodeModeSandbox;
}>()((effect) =>
	// @effect-diagnostics-next-line strictEffectProvide:off -- MCP request boundary assembles concrete tool capabilities in this call scope.
	Effect.provide(
		effect,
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
	recordResponse: true,
	registrations: StudioMcpRegistrations,
	pipeline: env.TELEMETRY_SPANS,
	context: (request: Request) => {
		const url = new URL(request.url);
		const attemptId = correlationIdHeader(request, "x-sketchi-attempt-id") ?? createId("attempt");
		const runId = correlationIdHeader(request, "x-sketchi-run-id") ?? createId("run");
		const traceId = correlationIdHeader(request, "x-sketchi-trace-id") ?? createId("trace");
		return {
			services: Context.make(StudioBindings, env).pipe(
				Context.add(StudioRequestMetadata, {
					request,
					method: request.method,
					origin: url.origin,
					path: `${url.pathname}${url.search}`,
					attemptId,
					runId,
					traceId,
				}),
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
