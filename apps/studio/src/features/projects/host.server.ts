import { CanvasSpec } from "@sketchi/drawing";
import "@tanstack/react-start/server-only";

import { ArtifactStorage, BuildRuntimeEnvironment } from "@sketchi/diagrams/build";
import { getArtifact } from "@sketchi/diagrams/canvas/artifact";
import { createId } from "@sketchi/observability";

import { makeStudioObjectStoreLayer, type StudioObjectBucket } from "./bucket.server";
import { makeIsoDateString, makeStudioRecordId } from "./contracts";
import { studioHttp } from "./http.server";
import { makeStudioRecordFactoryLayer, StudioProjectsLive } from "./service.server";
import { makeStudioSessionServiceLayer } from "./session.server";
import { StudioSourceArtifactError } from "./errors.server";
import { StudioSourceArtifactStore } from "./source-artifacts.server";
import { HttpServerError, HttpServerRequest, HttpServerResponse } from "effect/http";
import { DateTime, Effect, Layer, Schema, Result } from "effect";

import { StudioBindings } from "../../server/context.server";
import type { StudioEnv } from "../../server/studio-env.server";
import { ARTIFACTS_UNBOUND } from "../build/capabilities.server";

/**
 * Serves one `/api/studio/` projects request over the request's bucket and build capabilities.
 * It opens no span, so the router records the matched route (`http.route`) on the request's span.
 */
export const serveStudioProjects = Effect.fnUntraced(function* (request: Request) {
	const env = yield* StudioBindings;
	// Required, but a Worker deployed without it fails in the store, after the router has
	// recorded the route.
	const bucket: StudioEnv["SKETCHI_ARTIFACTS"] | undefined = env.SKETCHI_ARTIFACTS;
	const build = yield* Effect.context<ArtifactStorage | BuildRuntimeEnvironment>();
	const sourceArtifacts = StudioSourceArtifactStore.of({
		load: Effect.fn("playground.studio.sourceArtifact.load")(function* (artifactId: string) {
			// Source persistence consumes only the stored scene and diagram id;
			// HTTP URL/correlation metadata is not part of this lookup.
			const artifact = yield* getArtifact({
				artifactId,
				format: "scene",
				inline: true,
			}).pipe(Effect.provide(build));
			if (!artifact.ok) {
				return yield* StudioSourceArtifactError.make({
					artifactId,
					code: artifact.status,
					message: `Playground artifact "${artifactId}" is not available for Studio persistence.`,
					status: artifact.status === "storage_failed" ? 500 : 404,
				});
			}
			const scene = Schema.decodeUnknownResult(CanvasSpec, {
				errors: "all",
				reportInput: true,
			})(artifact.inline);
			if (!Result.isSuccess(scene)) {
				return yield* StudioSourceArtifactError.make({
					artifactId,
					code: "invalid_scene",
					message: `Playground artifact "${artifactId}" does not include a renderable scene.`,
					status: 422,
				});
			}
			return {
				diagramId: artifact.diagramId,
				title: scene.success.title,
			};
		}),
	});
	const dependencies = Layer.mergeAll(
		makeStudioRecordFactoryLayer({
			createId: (kind) => makeStudioRecordId(createId(kind)),
			now: DateTime.now.pipe(Effect.map((now) => makeIsoDateString(DateTime.formatIso(now)))),
		}),
		makeStudioSessionServiceLayer({ createSessionId: () => createId("anon") }),
		makeStudioObjectStoreLayer(bucket ?? unboundBucket),
		Layer.succeed(StudioSourceArtifactStore, sourceArtifacts),
	);
	return yield* Effect.scoped(
		Effect.gen(function* () {
			const http = yield* studioHttp;
			const response = yield* http.pipe(
				Effect.provideService(
					HttpServerRequest.HttpServerRequest,
					HttpServerRequest.fromWeb(request),
				),
				// A path or method no route serves answers as the router does: 404.
				Effect.catchIf(HttpServerError.isHttpServerError, (error) =>
					error.reason._tag === "RouteNotFound"
						? Effect.succeed(HttpServerResponse.empty({ status: 404 }))
						: Effect.fail(error),
				),
			);
			return HttpServerResponse.toWeb(response);
		}),
	).pipe(
		// @effect-diagnostics-next-line strictEffectProvide:off -- This HTTP entry point owns the request binding, native router and stateless projects layer in one scope.
		Effect.provide(StudioProjectsLive.pipe(Layer.provideMerge(dependencies))),
		Effect.catch(persistenceFailed),
	);
});

const unbound = () => Promise.reject(new Error(ARTIFACTS_UNBOUND));
const unboundBucket: StudioObjectBucket = {
	get: unbound,
	head: unbound,
	list: unbound,
	put: unbound,
};

/** Logs the failure, then answers 500 without its details. */
function persistenceFailed(error: unknown) {
	return Effect.logError("Studio persistence failed", { error }).pipe(
		Effect.as(
			Response.json(
				{ ok: false, code: "storage_failed", message: "Studio persistence failed." },
				{ status: 500, headers: { "Cache-Control": "no-store" } },
			),
		),
	);
}
