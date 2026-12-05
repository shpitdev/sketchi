import "@tanstack/react-start/server-only";

import {
	ArtifactStorage,
	ArtifactStorageError,
	type ArtifactStorageShape,
	makeObjectBucketArtifactStorage,
	BuildRuntimeEnvironment,
} from "@sketchi/diagrams/build";
import type { ArtifactFormat } from "@sketchi/drawing/artifacts";
import { Context, Effect, Layer } from "effect";
import { StudioBindings, StudioRequestMetadata } from "../../server/context.server";
import { createId } from "../../server/correlation.server";
import type { StudioEnv } from "../../server/studio-env.server";
import {
	createCloudflareBrowserRunArtifactRenderer,
	DEFAULT_ASSET_ORIGIN,
	type CloudflareBrowserRunRendererOptions,
} from "../render/browser-renderer.server";
import { studioCommunityIcons } from "./community-icons.server";
import { studioIconCatalog } from "./icon-catalog.server";

export const ARTIFACTS_UNBOUND = "SKETCHI_ARTIFACTS is not bound to this Worker.";

/** Storage for a Worker deployed without its bucket: every use logs and fails. */
const unboundArtifactStorage: ArtifactStorageShape = (() => {
	const unbound = (operation: "read" | "readManifest" | "write") =>
		Effect.logError(ARTIFACTS_UNBOUND).pipe(
			Effect.andThen(
				ArtifactStorageError.make({
					cause: new Error(ARTIFACTS_UNBOUND),
					message: ARTIFACTS_UNBOUND,
					operation,
				}),
			),
		);
	return {
		read: () => unbound("read"),
		readManifest: () => unbound("readManifest"),
		write: () => unbound("write"),
	};
})();

function artifactUrl(
	origin: string,
	input: { artifactId: string; format: ArtifactFormat },
): string {
	const url = new URL(`/api/v1/artifacts/${encodeURIComponent(input.artifactId)}`, origin);
	url.searchParams.set("format", input.format);
	url.searchParams.set("raw", "true");
	return url.toString();
}

export function rendererOptions(origin: string): CloudflareBrowserRunRendererOptions {
	if (!isLocalOrigin(origin)) {
		return { assetOrigin: origin };
	}
	return { assetOrigin: DEFAULT_ASSET_ORIGIN };
}

function isLocalOrigin(origin: string): boolean {
	try {
		const hostname = new URL(origin).hostname;
		return hostname === "localhost" || hostname === "127.0.0.1";
	} catch {
		return false;
	}
}

/** Build once in the HTTP request scope; callbacks receive this same context. */
export const StudioBuildRequestLive = Layer.effectContext(
	Effect.gen(function* () {
		const env = yield* StudioBindings;
		const metadata = yield* StudioRequestMetadata;
		// Required, but a Worker deployed without it must fail where the bucket is used.
		const bucket: StudioEnv["SKETCHI_ARTIFACTS"] | undefined = env.SKETCHI_ARTIFACTS;
		return Context.make(
			ArtifactStorage,
			bucket
				? makeObjectBucketArtifactStorage(bucket, { prefix: "codemode" })
				: unboundArtifactStorage,
		).pipe(
			Context.add(BuildRuntimeEnvironment, {
				createId,
				artifactUrl: (input) => artifactUrl(metadata.origin, input),
				...(env.ASSETS ? { icons: studioIconCatalog(env.ASSETS, metadata.origin) } : {}),
				...(env.COMMUNITY_ICONS
					? { communityIcons: studioCommunityIcons(env.COMMUNITY_ICONS) }
					: {}),
				...(env.CODEMODE_PNG_RENDERER
					? {
							renderer: createCloudflareBrowserRunArtifactRenderer(
								env.CODEMODE_PNG_RENDERER,
								rendererOptions(metadata.origin),
							),
						}
					: {}),
			}),
		);
	}),
);
