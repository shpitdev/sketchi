import { type Effect, type Schema } from "effect";
import { type BuildIssue } from "../build/build-issue";
import { type BuildResult } from "./build-receipts";
import { type OperationDocs } from "./operation-docs";
import { type OperationDeclarations } from "./type-declarations";

/** What `describeCodeMode` reads; a host that only documents an operation needs no more. */
export interface DescribedOperation {
	readonly name: string;
	/** `offered` names every operation of the host, so the text refers to no other. */
	readonly docs: (offered: ReadonlySet<string>) => OperationDocs;
	readonly declarations: OperationDeclarations;
}

export interface PatchResult {
	readonly ok: boolean;
	readonly status: string;
	readonly issues: readonly BuildIssue[];
}

interface OperationResults {
	readonly build: BuildResult;
	readonly patch: PatchResult;
	readonly lookup: unknown;
}

type OperationKind = keyof OperationResults;

export interface CodeModeOperation<
	Kind extends OperationKind,
	Name extends string,
	Request extends Schema.Top,
	Result extends OperationResults[Kind],
	R = never,
> extends DescribedOperation {
	readonly name: Name;
	readonly kind: Kind;
	readonly request: Request;
	/** Decode at the operation boundary, even when the caller has checked types. */
	readonly run: (input: unknown) => Effect.Effect<Result, never, R>;
}

export type RunnableCodeModeOperation<R> = {
	[K in OperationKind]: CodeModeOperation<K, string, Schema.Top, OperationResults[K], R>;
}[OperationKind];

type HasOperation<Operations extends readonly DescribedOperation[], Name> = [Operations] extends [
	readonly [infer First extends DescribedOperation, ...infer Rest extends DescribedOperation[]],
]
	? [First["name"]] extends [Name]
		? true
		: HasOperation<Rest, Name>
	: [Operations] extends [
				readonly [
					...infer Rest extends DescribedOperation[],
					infer Last extends DescribedOperation,
				],
		  ]
		? [Last["name"]] extends [Name]
			? true
			: HasOperation<Rest, Name>
		: false;

type RequiredCallNames<Operations extends readonly DescribedOperation[], Calls> = {
	[Name in keyof Calls]: HasOperation<Operations, Name> extends true ? Name : never;
}[keyof Calls];

// Only a required tuple slot guarantees a specific name. A string index is a lookup,
// not a guarantee; noUncheckedIndexedAccess already handles missing dictionary entries.
export type OfferedOperationCalls<
	Operations extends readonly DescribedOperation[],
	Calls,
> = string extends keyof Calls
	? Calls
	: Pick<Calls, RequiredCallNames<Operations, Calls>> &
			Partial<Omit<Calls, RequiredCallNames<Operations, Calls>>>;
