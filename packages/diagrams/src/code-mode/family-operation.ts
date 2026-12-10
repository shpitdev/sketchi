import { type Effect } from "effect";
import { type BuildResult } from "./build-receipts";
import { type CodeModeOperation } from "./operation";
import {
	type CatalogEntry,
	type CodeParameterText,
	type GuideExample,
	type RankedLine,
} from "./operation-docs";
import { requestTypes, type OperationDeclarations } from "./type-declarations";

/** A family's builder as a Code Mode operation, documented by the family's own docs. */
export function familyOperation<R>(family: {
	readonly operation: string;
	readonly docs: {
		readonly summary: string;
		readonly catalogOrder: number;
		readonly entry: (requestType: string) => CatalogEntry;
	};
	readonly declarations: OperationDeclarations;
	readonly codeParameter: CodeParameterText;
	readonly guideExamples?: readonly GuideExample[];
	readonly issueLines?: readonly RankedLine[];
	readonly build: (input: unknown) => Effect.Effect<BuildResult, never, R>;
}): CodeModeOperation<R> {
	const docs = {
		index: { role: "builder" as const, summary: family.docs.summary },
		codeParameter: family.codeParameter,
		entries: [
			{
				order: family.docs.catalogOrder,
				entry: family.docs.entry(requestTypes(family.operation, family.declarations)),
			},
		],
		...(family.guideExamples ? { guideExamples: family.guideExamples } : {}),
		...(family.issueLines ? { issueLines: family.issueLines } : {}),
	};
	return {
		name: family.operation,
		kind: "build",
		docs: () => docs,
		declarations: family.declarations,
		run: family.build,
	};
}
