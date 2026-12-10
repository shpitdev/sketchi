// A host that offers flowcharts only, in memory. check-flowchart-bundle.mjs bundles and runs it.
/* oxlint-disable @nx/enforce-module-boundaries -- This file stands in for a project outside the workspace, so it imports the package by name. */
import { describeCodeMode, flowchartOperations, sketchiClient } from "@sketchi/diagrams/code-mode";
import {
	ArtifactStorageMemory,
	makeBuildRuntimeEnvironmentLayer,
} from "@sketchi/diagrams/flowchart";
import { Layer } from "effect";

export const description = describeCodeMode({ operations: flowchartOperations });

export const client = sketchiClient({
	operations: flowchartOperations,
	services: Layer.mergeAll(ArtifactStorageMemory, makeBuildRuntimeEnvironmentLayer()),
});
