import { BuildIssue, type BuildIssueCode, type BuildIssueRef } from "./result";

import { type Cause, Schema } from "effect";

export function issue(input: {
	code: BuildIssueCode;
	severity?: BuildIssue["severity"];
	stage: BuildIssue["stage"];
	ref?: BuildIssueRef;
	message: string;
	hint: string;
}): BuildIssue {
	return {
		code: input.code,
		severity: input.severity ?? "error",
		stage: input.stage,
		...(input.ref ? { ref: input.ref } : {}),
		message: input.message,
		hint: input.hint,
	};
}

export function responseRequestId(requestId: string | undefined) {
	return requestId ? { requestId } : {};
}

export const FailureContextSchema = Schema.Struct({
	issues: Schema.Array(Schema.toEncoded(BuildIssue)).pipe(Schema.mutable),
});

/** A workflow's typed failure: the rejected status and the response context it carries. */
export interface CodeModeWorkflowFailure<Status extends string, C> extends Cause.YieldableError {
	readonly _tag: string;
	readonly status: Status;
	readonly context: C;
}

export function workflowFailure<
	const Tag extends string,
	const Statuses extends readonly string[],
	C extends { readonly issues: BuildIssue[] },
>(
	tag: Tag,
	status: Schema.Literals<Statuses>,
	context: Schema.Codec<C, unknown>,
): {
	readonly new: (input: {
		readonly status: Statuses[number];
		readonly context: C;
	}) => CodeModeWorkflowFailure<Statuses[number], C>;
} {
	class WorkflowFailure extends Schema.TaggedError<
		WorkflowFailure,
		{ readonly brand: unique symbol }
	>()(tag, {
		message: Schema.String,
		status,
		context,
	}) {
		static new(input: { readonly status: Statuses[number]; readonly context: C }): WorkflowFailure {
			// Failure context can contain the normalized input that failed validation.
			return WorkflowFailure.make(
				{
					...input,
					message: input.context.issues[0]?.message ?? input.status,
				},
				{ disableChecks: true },
			);
		}
	}
	return WorkflowFailure;
}

export function failureResult<Status extends string, Context>(error: {
	readonly status: Status;
	readonly context: Context;
}) {
	return { ok: false as const, status: error.status, ...error.context };
}
