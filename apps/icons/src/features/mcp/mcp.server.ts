import { serveStatelessMcp } from "@sketchi/cloudflare/mcp-http";
import type { TelemetryPipeline } from "@sketchi/observability";
import { Context, Effect, Layer } from "effect";
import { McpServer } from "effect/ai";
import { type IconAssetsBinding, IconSource } from "../catalog/catalog.server";
import { createId } from "../../shared/correlation";
import { corsPreflight, withCors } from "../../shared/cors";
import { IconToolkit, IconToolHandlers } from "./toolkit.server";

const IconMcpRegistrations = McpServer.toolkit(IconToolkit).pipe(Layer.provide(IconToolHandlers));

export interface IconsMcpEnv {
	readonly ASSETS: IconAssetsBinding;
	readonly TELEMETRY_SPANS?: TelemetryPipeline;
}

const iconMcpHost = (env: IconsMcpEnv) => ({
	name: "sketchi-icons",
	version: "1.0.0",
	serviceName: "sketchi-icons",
	spanName: "icons.mcp",
	recordResponse: false,
	registrations: IconMcpRegistrations,
	pipeline: env.TELEMETRY_SPANS,
	context: (request: Request) => ({
		services: Context.make(IconSource, { origin: new URL(request.url).origin, assets: env.ASSETS }),
		correlation: { requestId: createId("req"), runId: createId("run") },
	}),
});

/** Cloudflare fetch callback; native McpServer owns the HTTP protocol for each request. */
export const handleIconMcpRequest = (
	request: Request,
	env: IconsMcpEnv,
	waitUntil: (promise: Promise<unknown>) => void,
) =>
	request.method === "OPTIONS"
		? Promise.resolve(corsPreflight())
		: Effect.runPromise(
				serveStatelessMcp(request, iconMcpHost(env), waitUntil).pipe(Effect.map(withCors)),
				{ signal: request.signal },
			);
