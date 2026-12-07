import { type CanvasSpec } from "@sketchi/drawing";
import {
	BuildArtifactFormatSchema,
	InlineArtifactFormatSchema,
	type ArtifactBundle,
	type PartialArtifactBundle,
} from "@sketchi/drawing/artifacts";
import { Schema, type Effect } from "effect";

import { type BuildIssue } from "./build-issue";

/** The export choices the common artifact workflow actually needs. */
export const BuildOptions = Schema.Struct({
	artifactFormats: Schema.optionalKey(
		Schema.Array(BuildArtifactFormatSchema).pipe(Schema.mutable).check(Schema.isMinLength(1)),
	),
	inlineArtifacts: Schema.optionalKey(
		Schema.Array(InlineArtifactFormatSchema).pipe(Schema.mutable),
	),
	minQualityScore: Schema.optionalKey(
		Schema.Number.check(Schema.isFinite(), Schema.isBetween({ minimum: 0, maximum: 10 })),
	),
});
export interface BuildOptions extends Schema.Schema.Type<typeof BuildOptions> {}

export interface BuildDelivery {
	readonly requestId?: string;
	readonly options?: BuildOptions;
	readonly provenance?: ArtifactBundle["provenance"];
	readonly document?: unknown;
}
/** The existing export/store workflow and ID source, supplied by the real host. */
export interface ArtifactBuildCapabilities<R> {
	readonly createId: (kind: "build") => string;
	readonly exportScene: (
		scene: CanvasSpec,
		delivery: BuildDelivery,
	) => Effect.Effect<
		{ readonly artifact: ArtifactBundle; readonly issues: BuildIssue[] },
		{
			readonly status: "limit_exceeded" | "export_failed" | "storage_failed";
			readonly partial?: PartialArtifactBundle;
			readonly issues: BuildIssue[];
		},
		R
	>;
}
