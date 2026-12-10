import { type Effect } from "effect";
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

/**
 * One method of the sandbox's `sketchi` client: JSON in, JSON out. A build stores a new artifact
 * and leaves a receipt; a patch stores a changed artifact without one; a lookup stores nothing.
 */
export type CodeModeOperation<R = never> = DescribedOperation &
	(
		| {
				readonly kind: "build";
				readonly run: (input: unknown) => Effect.Effect<BuildResult, never, R>;
		  }
		| {
				readonly kind: "patch";
				readonly run: (input: unknown) => Effect.Effect<PatchResult, never, R>;
		  }
		| {
				readonly kind: "lookup";
				readonly run: (input: unknown) => Effect.Effect<unknown, never, R>;
		  }
	);
