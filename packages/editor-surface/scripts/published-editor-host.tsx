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
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { FlowchartEditor } from "./readme-flowchart-editor";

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
	const [changes, setChanges] = useState<string>();
	return (
		<main style={{ maxWidth: 918, margin: "32px auto", padding: "0 16px" }}>
			<h1>Order flow</h1>
			<FlowchartEditor
				scene={scene}
				flowchart={spec}
				onEdits={(changes) => setChanges(JSON.stringify(changes))}
			/>
			<output aria-label="Flowchart changes" style={{ overflowWrap: "anywhere" }}>
				{changes}
			</output>
		</main>
	);
}

void Effect.runPromise(storedFlowchart).then((stored) => {
	const root = document.getElementById("root");
	if (!root) throw new Error("Missing editor host root.");
	createRoot(root).render(<App {...stored} />);
});
