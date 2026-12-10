// A host that offers flowcharts only, in memory. check-flowchart-bundle.mjs bundles and runs it.
/* oxlint-disable @nx/enforce-module-boundaries -- This file stands in for a project outside the workspace, so it imports the package by name. */
import {
	codeModeOperationMap,
	describeCodeMode,
	flowchartOperations,
	sketchiClient,
} from "@sketchi/diagrams/code-mode";
import {
	ArtifactStorageMemory,
	BuildFlowchartRequest,
	type BuildFlowchartResult,
	flowchartEditsFromExcalidraw,
	makeBuildRuntimeEnvironmentLayer,
	StoredFlowchartDocumentSchema,
} from "@sketchi/diagrams/flowchart";
import { ExcalidrawFile } from "@sketchi/drawing/excalidraw";
import { Effect, Layer, Schema } from "effect";

export { describeCodeMode, flowchartOperations };

const services = Layer.mergeAll(ArtifactStorageMemory, makeBuildRuntimeEnvironmentLayer());

export const client = sketchiClient({ operations: flowchartOperations, services });
export const buildOnlyClient = sketchiClient({ operations: [flowchartOperations[0]], services });

export function readFlowchartEdits(document: unknown, canvas: unknown) {
	// @effect-diagnostics-next-line schemaSync:off -- The bundle check fails immediately on a bad stored document.
	const { spec } = Schema.decodeUnknownSync(StoredFlowchartDocumentSchema)(document);
	// @effect-diagnostics-next-line schemaSync:off -- The bundle check fails immediately on a bad Excalidraw export.
	const { elements } = Schema.decodeUnknownSync(ExcalidrawFile)(canvas);
	return flowchartEditsFromExcalidraw(spec, elements);
}

const request: typeof BuildFlowchartRequest.Encoded = {
	spec: { title: "Order", nodes: { cart: "Cart", pay: "Pay" }, edges: [["cart", "pay"]] },
};

export function buildOrder(): Promise<BuildFlowchartResult> {
	return client.buildFlowchart(request);
}

// Compiled, not run: exercise the API as a direct caller and as a sandbox host.
export async function checkHostTypes(name: string) {
	const renamed = sketchiClient({ operations: [{ ...flowchartOperations[0], name }], services });
	// @ts-expect-error A dynamic name does not guarantee any particular operation is present.
	await renamed.notInstalled(request);
	await renamed[name]?.(request);
	await renamed.dispose();
	await buildOnlyClient.buildFlowchart(request);
	const operations = flowchartOperations.slice(0, 1);
	const subset = sketchiClient({ operations, services });
	const { calls: subsetCalls } = Effect.runSync(codeModeOperationMap(operations));
	// @ts-expect-error A slice can omit the artifact reader.
	await subset.getArtifact({ artifactId: "flowchart-1" });
	// @ts-expect-error The same is true of the script namespace.
	await subset.scriptRun().sketchi.getArtifact({ artifactId: "flowchart-1" });
	// @ts-expect-error The Effect map must also check that the operation is present.
	const missingLookup = subsetCalls.getArtifact({ artifactId: "flowchart-1" });
	void missingLookup;
	await subset.buildFlowchart?.(request);
	await subset.dispose();
	// @ts-expect-error The request uses spec, not document.
	await client.buildFlowchart({ document: request.spec });
	// @ts-expect-error A flowchart-only client has no canvas builder.
	await client.createCanvas({});
	const { sketchi } = client.scriptRun();
	// @ts-expect-error Sandbox hosts get the same typed request.
	await sketchi.getArtifact({ artifactId: 42 });
	const { calls } = Effect.runSync(codeModeOperationMap(flowchartOperations));
	// @ts-expect-error The Effect map also exposes only the offered operations.
	calls.searchIcons({ q: "postgres" });
	// @ts-expect-error The Effect map takes the encoded request too.
	const invalidLookup = calls.getArtifact({ artifactId: "flowchart-1", format: "svg" });
	void invalidLookup;
	const built = await sketchi.buildFlowchart(request);
	if (!built.ok) {
		const issues = built.issues.map((issue) => issue.hint);
		return issues;
	}
	const artifact = await sketchi.getArtifact({ artifactId: built.artifact.artifactId });
	return artifact.ok ? artifact.mimeType : artifact.issues.map((issue) => issue.code);
}
