import { type Effect, type Schema } from "effect";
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
export function familyOperation<
	const Name extends string,
	Request extends Schema.Top,
	Result extends BuildResult,
	R,
>(family: {
	readonly operation: Name;
	readonly request: Request;
	readonly docs: {
		readonly summary: string;
		readonly catalogOrder: number;
		readonly entry: (requestType: string, offered: ReadonlySet<string>) => CatalogEntry;
	};
	readonly declarations: OperationDeclarations;
	readonly codeParameter: CodeParameterText;
	readonly guideExamples?: readonly GuideExample[];
	readonly issueLines?: readonly RankedLine[];
	readonly build: (input: unknown) => Effect.Effect<Result, never, R>;
}): CodeModeOperation<"build", Name, Request, Result, R> {
	const requestType = requestTypes(family.operation, family.declarations);
	return {
		name: family.operation,
		kind: "build",
		docs: (offered) => ({
			index: { role: "builder", summary: family.docs.summary },
			codeParameter: family.codeParameter,
			entries: [
				{ order: family.docs.catalogOrder, entry: family.docs.entry(requestType, offered) },
			],
			...(family.guideExamples ? { guideExamples: family.guideExamples } : {}),
			...(family.issueLines ? { issueLines: family.issueLines } : {}),
		}),
		declarations: family.declarations,
		request: family.request,
		run: family.build,
	};
}
