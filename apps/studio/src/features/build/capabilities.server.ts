import "@tanstack/react-start/server-only";

import {
	ArtifactStorage,
	makeObjectBucketArtifactStorage,
	BuildRuntimeEnvironment,
} from "@sketchi/diagrams/build";
import type { ArtifactFormat } from "@sketchi/drawing/artifacts";
import { Context, Effect, Layer } from "effect";
import { StudioBindings, StudioRequestMetadata } from "../../server/context.server";
import { createId } from "@sketchi/observability";
import {
	createCloudflareBrowserRunArtifactRenderer,
	DEFAULT_ASSET_ORIGIN,
	type CloudflareBrowserRunRendererOptions,
} from "../render/browser-renderer.server";
import { studioCommunityIcons } from "./community-icons.server";
import { studioIconCatalog } from "./icon-catalog.server";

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

/** Build once in the HTTP request scope. */
export const StudioBuildRequestLive = Layer.effectContext(
	Effect.gen(function* () {
		const env = yield* StudioBindings;
		const metadata = yield* StudioRequestMetadata;
		return Context.make(
			ArtifactStorage,
			makeObjectBucketArtifactStorage(env.SKETCHI_ARTIFACTS, { prefix: "codemode" }),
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
							pngRenderer: createCloudflareBrowserRunArtifactRenderer(
								env.CODEMODE_PNG_RENDERER,
								rendererOptions(metadata.origin),
							),
						}
					: {}),
			}),
		);
	}),
);
