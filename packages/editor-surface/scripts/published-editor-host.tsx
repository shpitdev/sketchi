/* oxlint-disable effecttsgo/any-unknown-in-error-context -- The package smoke type-checks these imports against the installed tarballs, not the workspace. */
import { DrawingEditor, type DrawingEditorProps } from "@shpitdev/sketchi-editor";
import "@shpitdev/sketchi-editor/styles.css";
import { ExcalidrawFile } from "@shpitdev/sketchi/drawing/excalidraw";
import {
	ArtifactStorageMemory,
	StoredFlowchartDocumentSchema,
	buildFlowchart,
	flowchartEditsFromExcalidraw,
	getArtifact,
	makeBuildRuntimeEnvironmentLayer,
} from "@shpitdev/sketchi/flowchart";
import { Effect, Layer, Schema } from "effect";
import { useCallback, useState } from "react";
import { createRoot } from "react-dom/client";

let nextId = 0;
const services = Layer.mergeAll(
	ArtifactStorageMemory,
	makeBuildRuntimeEnvironmentLayer({ createId: (prefix) => `${prefix}-${++nextId}` }),
);
const storedFlowchart = Effect.gen(function* () {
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

function App({ spec, scene }: Effect.Success<typeof storedFlowchart>) {
	const [edits, setEdits] = useState("[]");
	const onSceneChange = useCallback<NonNullable<DrawingEditorProps["onSceneChange"]>>(
		({ elements }) => setEdits(JSON.stringify(flowchartEditsFromExcalidraw(spec, elements).edits)),
		[spec],
	);
	return (
		<main style={{ maxWidth: 950, margin: "32px auto", padding: "0 16px" }}>
			<h1>Order flow</h1>
			<DrawingEditor title="Order canvas" scene={scene} onSceneChange={onSceneChange} />
			<output aria-label="Flowchart edits">{edits}</output>
		</main>
	);
}

void Effect.runPromise(storedFlowchart).then((stored) => {
	const root = document.getElementById("root");
	if (!root) throw new Error("Missing editor host root.");
	createRoot(root).render(<App {...stored} />);
});
