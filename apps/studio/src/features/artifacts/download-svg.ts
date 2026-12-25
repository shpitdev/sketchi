import { ExcalidrawScene } from "@sketchi/drawing/excalidraw";
import { Effect, Schema } from "effect";
import { HttpClient } from "effect/http";
import { Command } from "effect/ui";
import { HtmlFiles } from "effect/ui/html";

import { ArtifactsApi, orRequestError, StudioRequestError } from "../projects/api-clients";

export class DownloadSvg extends Command.Service<DownloadSvg>()("studio/DownloadSvg", {
	args: { artifactId: Schema.String },
	success: Schema.Void,
	error: StudioRequestError,
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const api = yield* ArtifactsApi;
			const client = yield* HttpClient.HttpClient;
			return Effect.fn("Studio.artifact.downloadSvg")(function* ({ artifactId }) {
				const { inline } = yield* api.getArtifact({
					params: { artifactId },
					query: { format: "excalidraw", inline: "true" },
				});
				const scene = yield* Schema.decodeUnknownEffect(ExcalidrawScene)(inline);
				const { sceneSvgFile } = yield* Effect.tryPromise(
					() => import("@sketchi/editor-surface/scene-image"),
				);
				const image = yield* Effect.provideService(
					sceneSvgFile(scene),
					HttpClient.HttpClient,
					client,
				);
				yield* HtmlFiles.download(new File([image], `${artifactId}.svg`, { type: image.type }));
			}, orRequestError("The SVG could not be made. Try again."));
		}),
	);
}
