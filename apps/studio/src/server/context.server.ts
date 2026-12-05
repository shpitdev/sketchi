import "@tanstack/react-start/server-only";

import { Context } from "effect";

import type { StudioEnv } from "./studio-env.server";

export interface StudioRequestMetadataShape {
	/** From `x-sketchi-attempt-id`, or created when the request started. */
	readonly attemptId: string;
	readonly method: string;
	readonly origin: string;
	readonly path: string;
	readonly request: Request;
	/** From `x-sketchi-run-id`, or created when the request started. */
	readonly runId: string;
	readonly traceId: string;
}

export class StudioBindings extends Context.Service<StudioBindings, StudioEnv>()(
	"@sketchi/studio/StudioBindings",
) {}

export class StudioRequestMetadata extends Context.Service<
	StudioRequestMetadata,
	StudioRequestMetadataShape
>()("@sketchi/studio/StudioRequestMetadata") {}

export interface StudioPlatformBoundaryShape {
	readonly waitUntilPromise: (promise: Promise<unknown>) => void;
}

export type StudioRequestServices = StudioBindings | StudioRequestMetadata;
