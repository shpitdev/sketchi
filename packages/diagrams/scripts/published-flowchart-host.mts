/* oxlint-disable effecttsgo/any-unknown-in-error-context -- The workspace cannot resolve the published imports; the package smoke type-checks this host against the installed tarball. */
import { Client, CodeMode, Drawing, Excalidraw, Flowchart } from "@shpitdev/sketchi";
import { Effect, Layer, Schema } from "effect";

function check(condition: unknown, message: string): asserts condition {
	if (!condition) throw new Error(message);
}

const diagramType: Client.DiagramTypeValue = "flowchart";
const request: typeof Flowchart.BuildFlowchartRequest.Encoded = {
	spec: { title: "Order", nodes: { cart: "Cart", pay: "Pay" }, edges: [["cart", "pay"]] },
};
let nextId = 0;
const services = Layer.mergeAll(
	Flowchart.ArtifactStorageMemory,
	Flowchart.makeBuildRuntimeEnvironmentLayer({ createId: (prefix) => `${prefix}-${++nextId}` }),
);

await Effect.runPromise(
	Effect.gen(function* () {
		const built = yield* Flowchart.buildFlowchart(request);
		check(built.ok, `Could not build a flowchart: ${JSON.stringify(built)}`);
		const { artifactId } = built.artifact;
		const document = yield* Flowchart.getArtifact({ artifactId, format: "document", inline: true });
		const canvas = yield* Flowchart.getArtifact({ artifactId, format: "excalidraw", inline: true });
		check(document.ok && canvas.ok, "The built flowchart did not store both artifacts.");
		const stored = yield* Schema.decodeUnknownEffect(Flowchart.StoredFlowchartDocumentSchema)(
			document.inline,
		);
		const file = yield* Schema.decodeUnknownEffect(Excalidraw.ExcalidrawFile)(canvas.inline);
		const label = "Pay for order";
		const { edits } = Flowchart.flowchartEditsFromExcalidraw(
			stored.spec,
			file.elements.map((element) =>
				element.id === "label:pay" ? { ...element, text: label, originalText: label } : element,
			),
		);
		const edited = yield* Flowchart.editFlowchart({ artifactId, edits });
		check(edited.ok, `Could not apply Excalidraw edits: ${JSON.stringify(edited)}`);
		const updated = yield* Flowchart.getArtifact({
			artifactId: edited.artifact.artifactId,
			format: "document",
			inline: true,
		});
		check(updated.ok, "The edited document was not stored.");
		const { spec, type } = yield* Schema.decodeUnknownEffect(
			Flowchart.StoredFlowchartDocumentSchema,
		)(updated.inline);
		check(type === diagramType && spec.nodes.pay === label, "The edited label did not round-trip.");
		check(typeof Drawing.compileCanvasSpec === "function", "The drawing entry could not load.");
		const composed: (typeof file.elements)[number][] = [
			...file.elements,
			...file.elements.map((element) => ({ ...element, id: `second:${element.id}` })),
		];
		const ids = composed.map((element) => element.id);
		Excalidraw.reindexExcalidrawElements(composed);
		let previous = "";
		for (const [index, element] of composed.entries()) {
			check(
				element.id === ids[index] && typeof element.index === "string" && element.index > previous,
				"Reindexing changed element order or left colliding indices.",
			);
			previous = element.index;
		}
	}).pipe(Effect.provide(services)),
);

const operations = CodeMode.flowchartOperations;
const client = CodeMode.sketchiClient({ operations, services });
try {
	const run = client.scriptRun();
	const built: Flowchart.BuildFlowchartResult = await run.sketchi.buildFlowchart(request);
	check(
		built.ok && run.builds().length === 1,
		"The typed client did not build or record a receipt.",
	);
	const docs = CodeMode.describeCodeMode({ operations });
	check(
		docs.types.includes("buildFlowchart(input:") && !docs.types.includes("buildMindmap(input:"),
		"Code mode did not describe only the offered operations.",
	);
} finally {
	await client.dispose();
}
