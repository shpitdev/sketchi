import { ExcalidrawScene } from "@sketchi/drawing/excalidraw";
import { downloadBlob } from "@sketchi/ui/lib/browser-actions";
import { Effect, Layer, Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import { Atom } from "effect/reactivity";
import { DiagramsApi, StudioRequestError } from "../projects/client";
import { sceneSvgFile } from "@sketchi/editor-surface/scene-image";

const downloadSvg = Effect.fn("Studio.artifact.downloadSvg")(
	function* (artifactId: string) {
		const client = yield* DiagramsApi;
		const { inline } = yield* client.canvas.getArtifact({
			params: { artifactId },
			query: { format: "excalidraw", inline: "true" },
		});
		const scene = yield* Schema.decodeUnknownEffect(ExcalidrawScene)(inline);
		downloadBlob(yield* sceneSvgFile(scene), `${artifactId}.svg`);
	},
	Effect.mapError(
		(cause) => new StudioRequestError({ message: "The SVG could not be made. Try again.", cause }),
	),
);

const downloadRuntime = Atom.runtime((get) =>
	Layer.merge(get(DiagramsApi.runtime.layer), FetchHttpClient.layer),
);

export const svgDownload = downloadRuntime.fn(downloadSvg);
