import { Array as Arr, Schema, SchemaGetter } from "effect";
import { HttpApiSchema } from "effect/http-api";

import { isFamilyInvalidStatus, type FamilyInvalidStatus } from "./build/family-build-contracts";

const FAILURE_HTTP_STATUS = {
	invalid_input: 400,
	unsupported_model: 400,
	invalid_edit: 422,
	invalid_canvas: 422,
	invalid_generated_document: 422,
	quality_failed: 422,
	unsupported_operation: 422,
	connectivity_changed: 422,
	unsupported_diagram_type: 422,
	malformed_output: 422,
	limit_exceeded: 413,
	not_found: 404,
	format_unavailable: 404,
	source_unavailable: 404,
	target_not_found: 404,
	expired: 410,
	render_failed: 500,
	export_failed: 500,
	storage_failed: 500,
	provider_failed: 502,
	generation_timeout: 504,
} as const;
export type FailureStatus = keyof typeof FAILURE_HTTP_STATUS | FamilyInvalidStatus;
export function failureHttpStatus(status: FailureStatus): number {
	return isFamilyInvalidStatus(status) ? 422 : FAILURE_HTTP_STATUS[status];
}

// Only the body travels; the status is the response's.
export interface HttpFailure<A> {
	readonly httpStatus: number;
	readonly body: A;
}

type Rejection = Schema.Codec<unknown, unknown> & {
	readonly fields: { readonly status: { readonly literals: ReadonlyArray<FailureStatus> } };
};

function failureAt<A, I>(rejected: Schema.Codec<A, I>, httpStatus: number) {
	return rejected.pipe(
		Schema.decodeTo(
			Schema.Struct({ httpStatus: Schema.Literal(httpStatus), body: Schema.toType(rejected) }),
			{
				decode: SchemaGetter.transform((body: A) => ({ httpStatus, body })),
				encode: SchemaGetter.transform((value: HttpFailure<A>) => value.body),
			},
		),
		HttpApiSchema.status(httpStatus),
	);
}

export function failures<S extends Rejection>(rejected: S, also: ReadonlyArray<number> = []) {
	const statuses = Arr.dedupe([
		...Arr.map(rejected.fields.status.literals, (status) => failureHttpStatus(status)),
		...also,
	]);
	return Arr.map(statuses, (httpStatus) =>
		failureAt<S["Type"], S["Encoded"]>(rejected, httpStatus),
	);
}

export function httpFailure<A extends { readonly status: FailureStatus }>(
	body: A,
	httpStatus: number = failureHttpStatus(body.status),
): HttpFailure<A> {
	return { httpStatus, body };
}
