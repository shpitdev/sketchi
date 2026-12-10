import { docsForTopic, formatTopicDocs, searchCatalog } from "@sketchi/diagrams/code-mode";
import { Schema } from "effect";
import "@tanstack/react-start/server-only";
import { studioCodeMode } from "./studio-operations.server";
const CodeModeDocsTopicContract = Schema.Literals(studioCodeMode.topics).annotate({
	default: "overview",
});
const CodeModeDocsRequestContract = Schema.Struct({
	topic: Schema.optionalKey(CodeModeDocsTopicContract),
});
export const CodeModeDocsRequestSchema = CodeModeDocsRequestContract;
export type CodeModeDocsRequest = typeof CodeModeDocsRequestContract.Type;
const CodeModeSearchLimit = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 }));
const CodeModeSearchRequestContract = Schema.Struct({
	query: Schema.NonEmptyString,
	limit: Schema.optionalKey(CodeModeSearchLimit),
});
export const CodeModeSearchRequestSchema = CodeModeSearchRequestContract;
export type CodeModeSearchRequest = typeof CodeModeSearchRequestContract.Type;
const CodeExampleContract = Schema.Struct({
	title: Schema.String,
	language: Schema.Literals(["js", "json", "ts"]),
	code: Schema.String,
});
const CodeModeDocsResultContract = Schema.Struct({
	topic: CodeModeDocsTopicContract,
	content: Schema.String,
	examples: Schema.Array(CodeExampleContract).pipe(Schema.mutable),
	version: Schema.String,
});
export const CodeModeDocsResultSchema = CodeModeDocsResultContract;
export type DocsResult = typeof CodeModeDocsResultContract.Type & Record<string, unknown>;
const CodeModeSearchHitContract = Schema.Struct({
	id: Schema.String,
	kind: Schema.Literals(["operation", "schema", "issue", "example", "non_goal"]),
	title: Schema.String,
	snippet: Schema.String,
	score: Schema.Finite,
});
const CodeModeSearchResultContract = Schema.Struct({
	query: Schema.String,
	results: Schema.Array(CodeModeSearchHitContract).pipe(Schema.mutable),
});
export const CodeModeSearchResultSchema = CodeModeSearchResultContract;
export type SearchResult = typeof CodeModeSearchResultContract.Type & Record<string, unknown>;
export const SKETCHI_CODE_MODE_VERSION = "2026-09-04";
export const SKETCHI_EXECUTE_DESCRIPTION = studioCodeMode.executeDescription;
export const SKETCHI_EXECUTE_CODE_DESCRIPTION = studioCodeMode.codeParameterDescription;
export function getCodeModeDocs(input: CodeModeDocsRequest): DocsResult {
	const docs = docsForTopic(studioCodeMode.catalog, input.topic ?? "overview");
	return { ...docs, examples: [...docs.examples], version: SKETCHI_CODE_MODE_VERSION };
}
export const formatCodeModeDocs = formatTopicDocs;
export function searchCodeModeDocs(input: CodeModeSearchRequest): SearchResult {
	return {
		query: input.query,
		results: searchCatalog(studioCodeMode.catalog, { query: input.query, limit: input.limit ?? 8 }),
	};
}
