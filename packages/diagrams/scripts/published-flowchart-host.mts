/* oxlint-disable effecttsgo/any-unknown-in-error-context -- The workspace cannot resolve the published imports; the package smoke type-checks this host against the installed tarball. */
import type { DiagramTypeValue } from "@shpitdev/sketchi/client";
import { describeCodeMode, flowchartOperations, sketchiClient } from "@shpitdev/sketchi/code-mode";
import { compileCanvasSpec } from "@shpitdev/sketchi/drawing";
import { ExcalidrawFile, reindexExcalidrawElements } from "@shpitdev/sketchi/drawing/excalidraw";
import {
	ArtifactStorageMemory,
	BuildFlowchartRequest,
	type BuildFlowchartResult,
	StoredFlowchartDocumentSchema,
	buildFlowchart,
	editFlowchart,
	flowchartEditsFromExcalidraw,
	getArtifact,
	makeBuildRuntimeEnvironmentLayer,
} from "@shpitdev/sketchi/flowchart";
import { Effect, Layer, Schema } from "effect";

function check(condition: unknown, message: string): asserts condition {
	if (!condition) throw new Error(message);
}

const diagramType: DiagramTypeValue = "flowchart";
const request: typeof BuildFlowchartRequest.Encoded = {
	spec: { title: "Order", nodes: { cart: "Cart", pay: "Pay" }, edges: [["cart", "pay"]] },
};
let nextId = 0;
const services = Layer.mergeAll(
	ArtifactStorageMemory,
	makeBuildRuntimeEnvironmentLayer({ createId: (prefix) => `${prefix}-${++nextId}` }),
);

await Effect.runPromise(
	Effect.gen(function* () {
		const built = yield* buildFlowchart(request);
		check(built.ok, `Could not build a flowchart: ${JSON.stringify(built)}`);
		const { artifactId } = built.artifact;
		const document = yield* getArtifact({ artifactId, format: "document", inline: true });
		const canvas = yield* getArtifact({ artifactId, format: "excalidraw", inline: true });
		check(document.ok && canvas.ok, "The built flowchart did not store both artifacts.");
		const stored = yield* Schema.decodeUnknownEffect(StoredFlowchartDocumentSchema)(
			document.inline,
		);
		const file = yield* Schema.decodeUnknownEffect(ExcalidrawFile)(canvas.inline);
		const label = "Pay for order";
		const { edits } = flowchartEditsFromExcalidraw(
			stored.spec,
			file.elements.map((element) =>
				element.id === "label:pay" ? { ...element, text: label, originalText: label } : element,
			),
		);
		const edited = yield* editFlowchart({ artifactId, edits });
		check(edited.ok, `Could not apply Excalidraw edits: ${JSON.stringify(edited)}`);
		const updated = yield* getArtifact({
			artifactId: edited.artifact.artifactId,
			format: "document",
			inline: true,
		});
		check(updated.ok, "The edited document was not stored.");
		const { spec, type } = yield* Schema.decodeUnknownEffect(StoredFlowchartDocumentSchema)(
			updated.inline,
		);
		check(type === diagramType && spec.nodes.pay === label, "The edited label did not round-trip.");
		check(typeof compileCanvasSpec === "function", "The drawing entry could not load.");
		const composed: (typeof file.elements)[number][] = [
			...file.elements,
			...file.elements.map((element) => ({ ...element, id: `second:${element.id}` })),
		];
		const ids = composed.map((element) => element.id);
		reindexExcalidrawElements(composed);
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

const client = sketchiClient({ operations: flowchartOperations, services });
try {
	const run = client.scriptRun();
	const built: BuildFlowchartResult = await run.sketchi.buildFlowchart(request);
	check(
		built.ok && run.builds().length === 1,
		"The typed client did not build or record a receipt.",
	);
	const docs = describeCodeMode({ operations: flowchartOperations });
	check(
		docs.types.includes("buildFlowchart(input:") && !docs.types.includes("buildMindmap(input:"),
		"Code mode did not describe only the offered operations.",
	);
} finally {
	await client.dispose();
}
