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
	type BuildFlowchartResult,
	flowchartEditsFromExcalidraw,
	makeBuildRuntimeEnvironmentLayer,
	StoredFlowchartDocumentSchema,
} from "@sketchi/diagrams/flowchart";
import { ExcalidrawFile } from "@sketchi/drawing/excalidraw";
import { Effect, Layer, Schema } from "effect";

export { describeCodeMode, flowchartOperations };

export const client = sketchiClient({
	operations: flowchartOperations,
	services: Layer.mergeAll(ArtifactStorageMemory, makeBuildRuntimeEnvironmentLayer()),
});

export function readFlowchartEdits(document: unknown, canvas: unknown) {
	// @effect-diagnostics-next-line schemaSync:off -- The bundle check fails immediately on a bad stored document.
	const { spec } = Schema.decodeUnknownSync(StoredFlowchartDocumentSchema)(document);
	// @effect-diagnostics-next-line schemaSync:off -- The bundle check fails immediately on a bad Excalidraw export.
	const { elements } = Schema.decodeUnknownSync(ExcalidrawFile)(canvas);
	return flowchartEditsFromExcalidraw(spec, elements);
}

const request = {
	spec: { title: "Order", nodes: { cart: "Cart", pay: "Pay" }, edges: [["cart", "pay"]] },
} as const;

export function buildOrder(): Promise<BuildFlowchartResult> {
	return client.buildFlowchart(request);
}

// Compiled, not run: exercise the API as a direct caller and as a sandbox host.
export async function checkHostTypes() {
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
