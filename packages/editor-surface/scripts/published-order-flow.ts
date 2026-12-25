/* oxlint-disable effecttsgo/any-unknown-in-error-context -- The package smoke type-checks these imports against the installed tarballs, not the workspace. */
import { ExcalidrawFile } from "@shpitdev/sketchi/drawing/excalidraw";
import {
	ArtifactStorageMemory,
	StoredFlowchartDocumentSchema,
	buildFlowchart,
	getArtifact,
	makeBuildRuntimeEnvironmentLayer,
} from "@shpitdev/sketchi/flowchart";
import { Effect, Layer, Schema } from "effect";

let nextId = 0;
const services = Layer.mergeAll(
	ArtifactStorageMemory,
	makeBuildRuntimeEnvironmentLayer({ createId: (prefix) => `${prefix}-${++nextId}` }),
);
export const storedFlowchart = Effect.gen(function* () {
	const built = yield* buildFlowchart({
		spec: { title: "Order flow", nodes: { cart: "Cart", pay: "Pay" }, edges: [["cart", "pay"]] },
	});
	if (!built.ok) return yield* Effect.die("Could not build the order flow.");
	const { artifactId } = built.artifact;
	const document = yield* getArtifact({ artifactId, format: "document", inline: true });
	const canvas = yield* getArtifact({ artifactId, format: "excalidraw", inline: true });
	if (!document.ok || !canvas.ok) return yield* Effect.die("The order flow was not stored.");
	const { spec } = yield* Schema.decodeUnknownEffect(StoredFlowchartDocumentSchema)(
		document.inline,
	);
	const scene = yield* Schema.decodeUnknownEffect(ExcalidrawFile)(canvas.inline);
	return { spec, scene };
}).pipe(Effect.provide(services));
