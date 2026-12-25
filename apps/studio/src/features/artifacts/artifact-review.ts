import { CanvasSpec } from "@sketchi/drawing";
import { ArtifactProvenance } from "@sketchi/drawing/artifacts";
import { convertSceneToExcalidraw, ExcalidrawScene } from "@sketchi/drawing/excalidraw";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";

import {
	ArtifactsApi,
	orRequestError,
	readOnceWhileOpen,
	StudioRequestError,
} from "../projects/api-clients";

export function artifactFileUrls(artifactId: string) {
	const encoded = encodeURIComponent(artifactId);
	return {
		drawing: `/api/v1/artifacts/${encoded}?format=excalidraw&raw=true`,
		scene: `/api/v1/artifacts/${encoded}?format=scene&raw=true`,
	};
}

const StoredArtifact = Schema.Struct({
	drawing: ExcalidrawScene,
	/** The artifact this one was made from, if any. */
	provenance: Schema.optionalKey(ArtifactProvenance),
	title: Schema.String,
});

export const loadArtifact = Effect.fn("Studio.artifact.review")(function* (artifactId: string) {
	const api = yield* ArtifactsApi;
	const { inline, provenance } = yield* api
		.getArtifact({ params: { artifactId }, query: { format: "scene", inline: "true" } })
		.pipe(orRequestError("Artifact could not be loaded."));
	const scene = yield* Schema.decodeUnknownEffect(CanvasSpec, { errors: "all" })(inline).pipe(
		orRequestError("Artifact scene could not be rendered."),
	);
	return {
		drawing: convertSceneToExcalidraw(scene),
		title: scene.title,
		...(provenance ? { provenance } : {}),
	};
});

export class ArtifactReview extends Query.Service<ArtifactReview>()("studio/ArtifactReview", {
	...readOnceWhileOpen,
	args: { artifactId: Schema.String },
	success: StoredArtifact,
	error: StudioRequestError,
}) {
	static readonly layer = this.toLayer(({ artifactId }) => loadArtifact(artifactId));
}
