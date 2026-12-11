import { type CanvasSpec } from "@sketchi/drawing";
import { type ArtifactFormat } from "@sketchi/drawing/artifacts";
import { Context, Effect, Layer, Schema } from "effect";

import { type BuildCommunityIcons, type BuildIconCatalog } from "../icons/node-logos";

export interface BuildRuntimeOptions {
	createId?: (prefix: string) => string;
	icons?: BuildIconCatalog;
	communityIcons?: BuildCommunityIcons;
	pngRenderer?: PngRenderer;
	defaultPng?: {
		deadlineMillis: number;
		hint: string;
	};
	fillNamedLogos?: boolean;
	artifactUrl?: (input: { artifactId: string; format: ArtifactFormat }) => string;
}

export class BuildRuntimeEnvironment extends Context.Service<
	BuildRuntimeEnvironment,
	Required<Pick<BuildRuntimeOptions, "createId">> &
		Pick<
			BuildRuntimeOptions,
			"artifactUrl" | "communityIcons" | "icons" | "pngRenderer" | "defaultPng" | "fillNamedLogos"
		>
>()("@sketchi/diagrams/BuildRuntimeEnvironment") {}

export function makeBuildRuntimeEnvironmentLayer(options: BuildRuntimeOptions = {}) {
	return Layer.succeed(BuildRuntimeEnvironment, {
		createId: options.createId ?? defaultCreateId,
		...(options.icons ? { icons: options.icons } : {}),
		...(options.communityIcons ? { communityIcons: options.communityIcons } : {}),
		...(options.pngRenderer ? { pngRenderer: options.pngRenderer } : {}),
		...(options.defaultPng ? { defaultPng: options.defaultPng } : {}),
		...(options.artifactUrl ? { artifactUrl: options.artifactUrl } : {}),
		...(options.fillNamedLogos ? { fillNamedLogos: true } : {}),
	});
}

function defaultCreateId(prefix: string): string {
	// @effect-diagnostics-next-line cryptoRandomUUID:off -- The synchronous build ID service supplies a unique id at its host boundary.
	return `${prefix}_${globalThis.crypto.randomUUID()}`;
}

export class PngRenderFailed extends Schema.TaggedError<
	PngRenderFailed,
	{ readonly brand: unique symbol }
>()("PngRenderFailed", { cause: Schema.Defect(), message: Schema.String }) {}

/** @public */
export type TaggedArtifactRenderFailure = Pick<PngRenderFailed, "message"> & {
	readonly _tag: string;
};

export interface PngRenderer<E extends TaggedArtifactRenderFailure = TaggedArtifactRenderFailure> {
	renderPng(input: {
		scene: CanvasSpec;
		excalidraw: unknown;
	}): Effect.Effect<ArrayBuffer | Uint8Array, E>;
}
