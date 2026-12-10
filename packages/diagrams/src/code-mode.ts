export { describeCodeMode, type CodeModeDescription } from "./code-mode/describe-code-mode";
export {
	docsForTopic,
	formatTopicDocs,
	searchCatalog,
	type CatalogSearchHit,
	type TopicDocs,
} from "./code-mode/docs-catalog-lookup";
export {
	type CodeModeOperation,
	type DescribedOperation,
	type PatchResult,
	type RunnableCodeModeOperation,
} from "./code-mode/operation";
export {
	type CatalogEntry,
	type CodeExample,
	type CodeParameterText,
	type GuideExample,
	type OperationDocs,
	type OrderedCatalogEntry,
	type RankedLine,
} from "./code-mode/operation-docs";
export {
	requestTypes,
	type OperationDeclarations,
	type SharedDeclaration,
} from "./code-mode/type-declarations";
export * as sharedDeclarations from "./code-mode/declarations/shared.generated";
export { codeModeOperationMap, type CodeModeCall } from "./code-mode/operation-map";
export { sketchiClient, type SketchiCall, type SketchiClient } from "./code-mode/sketchi-client";
export {
	ArtifactFormatReferences,
	artifactFormatReferences,
	buildReceiptSchema,
	compactBuildResult,
	type BuildReceipt,
	type BuildResult,
} from "./code-mode/build-receipts";
export {
	buildFlowchartOperation,
	editFlowchartOperation,
	flowchartOperations,
	getArtifactOperation,
	type BuildFlowchartOperation,
	type EditFlowchartOperation,
	type FlowchartOperations,
	type GetArtifactOperation,
} from "./code-mode/flowchart-operations";
