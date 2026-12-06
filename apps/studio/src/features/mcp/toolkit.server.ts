import "@tanstack/react-start/server-only";

import { ArtifactStorage, BuildRuntimeEnvironment } from "@sketchi/diagrams/build";
import { Effect, Schema } from "effect";
import { Prompt, Tool, Toolkit } from "effect/ai";
import { StudioBindings, StudioRequestMetadata } from "../../server/context.server";
import { StudioCodeModeUsage } from "../build/usage-events.server";
import {
	CodeModeDocsRequestSchema,
	CodeModeDocsResultSchema,
	CodeModeSearchRequestSchema,
	CodeModeSearchResultSchema,
	formatCodeModeDocs,
	getCodeModeDocs,
	searchCodeModeDocs,
	SKETCHI_EXECUTE_DESCRIPTION,
} from "./mcp-docs.server";
import {
	ExecuteRequestSchema,
	ExecuteResultSchema,
	executeSketchiCodeMode,
} from "./execute.server";
import { CodeModeSandbox } from "./sandbox.server";

const Docs = Tool.make("docs", {
	description:
		"Read the request type, rules and a runnable example for a sketchi operation, or the overview, issues, patchOperations and examples topics.",
	parameters: CodeModeDocsRequestSchema,
	success: CodeModeDocsResultSchema,
	// Models read docs as text; types and examples escaped inside JSON cost tokens and clarity.
	toModelOutput: (docs) => [Prompt.makePart("text", { text: formatCodeModeDocs(docs) })],
})
	.annotate(Tool.Title, "Sketchi Code Mode docs")
	.annotate(Tool.Readonly, true)
	.annotate(Tool.Idempotent, true);
const Search = Tool.make("search", {
	description:
		"Search Sketchi Code Mode operations, schemas, examples, non-goals, and repair hints.",
	parameters: CodeModeSearchRequestSchema,
	success: CodeModeSearchResultSchema,
})
	.annotate(Tool.Title, "Search Sketchi Code Mode docs")
	.annotate(Tool.Readonly, true)
	.annotate(Tool.Idempotent, true);
const Execute = Tool.make("execute", {
	description: SKETCHI_EXECUTE_DESCRIPTION,
	parameters: ExecuteRequestSchema,
	success: ExecuteResultSchema,
	// What to do next leads; the JSON result follows.
	toModelOutput: (result) => {
		const lead =
			result.coverageNotice ??
			result.finalResponseText ??
			result.artifactDelivery?.finalResponseText;
		// @effect-diagnostics-next-line schemaSync:off -- Tool.toModelOutput is synchronous and the result is JSON-safe.
		const json = Schema.encodeSync(Schema.fromJsonString(ExecuteResultSchema))(result);
		return [
			...(lead === undefined ? [] : [Prompt.makePart("text", { text: lead })]),
			Prompt.makePart("text", { text: json }),
		];
	},
	dependencies: [
		StudioBindings,
		StudioRequestMetadata,
		ArtifactStorage,
		BuildRuntimeEnvironment,
		StudioCodeModeUsage,
		CodeModeSandbox,
	],
})
	.annotate(Tool.Title, "Execute Sketchi Code Mode")
	.annotate(Tool.Readonly, false)
	.annotate(Tool.Destructive, false)
	.annotate(Tool.Idempotent, false)
	.annotate(Tool.OpenWorld, false);

export const SketchiToolkit = Toolkit.make(Docs, Search, Execute);
export const SketchiToolHandlers = SketchiToolkit.toLayer({
	docs: Effect.fn("sketchi.tools.docs")((input) => Effect.sync(() => getCodeModeDocs(input))),
	search: Effect.fn("sketchi.tools.search")((input) =>
		Effect.sync(() => searchCodeModeDocs(input)),
	),
	execute: executeSketchiCodeMode,
});
