import { Array as Arr, Schema, SchemaGetter } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import { CANVAS_LIMITS } from "@sketchi/drawing";

import {
	EditFlowchartAccepted,
	EditFlowchartRejected,
	EditFlowchartRequest,
} from "./build/edit-flowchart-schemas";
import { GetArtifactAccepted, GetArtifactRejected } from "./artifacts/get-artifact-schemas";
import {
	CreateCanvasAccepted,
	CreateCanvasRejected,
	CreateCanvasRequest,
} from "./canvas/create-canvas-schemas";
import {
	ApplyDiagramPatchAccepted,
	ApplyDiagramPatchRejected,
	ApplyDiagramPatchRequest,
} from "./patch/patch-schemas";
import {
	families,
	isFamilyInvalidStatus,
	type DiagramFamily,
	type FamilyInvalidStatus,
} from "./family-registry";
import { GenerateAccepted, GenerateRejected, GenerateRequest } from "./generate/generate-schemas";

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

export const MAX_BUILD_REQUEST_BYTES = 256 * 1024;
/** A canvas or patch carries a scene up to the canvas limit, with room for the request around it. */
export const MAX_CANVAS_REQUEST_BYTES = CANVAS_LIMITS.maxSerializedBytes + 64 * 1024;

/**
 * A refusal as it is failed and decoded in memory: the response body and the HTTP status it is
 * sent with. Only the body travels; the status is the response's.
 */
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

function failures<S extends Rejection>(rejected: S, also: ReadonlyArray<number> = []) {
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

const familyGroup = (family: DiagramFamily) =>
	HttpApiGroup.make(family.type).add(
		HttpApiEndpoint.post("build", family.path, {
			payload: family.request,
			success: family.contracts.accepted,
			error: failures(family.contracts.rejected, [413]),
		}),
	);

export const DiagramsHttpApi = HttpApi.make("SketchiDiagramsApi")
	.add(...Arr.map(families, familyGroup))
	.add(
		HttpApiGroup.make("edit").add(
			HttpApiEndpoint.post("flowchart", "/api/v1/flowcharts/edit", {
				payload: EditFlowchartRequest,
				success: EditFlowchartAccepted,
				error: failures(EditFlowchartRejected, [413]),
			}),
		),
	)
	.add(
		HttpApiGroup.make("canvas").add(
			HttpApiEndpoint.post("createCanvas", "/api/v1/canvases/create", {
				payload: CreateCanvasRequest,
				success: CreateCanvasAccepted,
				error: failures(CreateCanvasRejected),
			}),
			HttpApiEndpoint.get("getArtifact", "/api/v1/artifacts/:artifactId", {
				params: { artifactId: Schema.String },
				query: {
					format: Schema.optionalKey(Schema.String),
					inline: Schema.optionalKey(Schema.String),
					raw: Schema.optionalKey(Schema.String),
				},
				success: GetArtifactAccepted,
				error: failures(GetArtifactRejected),
			}),
			HttpApiEndpoint.post("patchArtifact", "/api/v1/artifacts/:artifactId/patch", {
				params: { artifactId: Schema.String },
				payload: ApplyDiagramPatchRequest.mapFields((fields) => ({
					...fields,
					source: Schema.optionalKey(fields.source),
				})),
				success: ApplyDiagramPatchAccepted,
				error: failures(ApplyDiagramPatchRejected),
			}),
		),
	)
	.add(
		HttpApiGroup.make("generate").add(
			HttpApiEndpoint.post("generate", "/api/v1/generate", {
				payload: GenerateRequest,
				success: GenerateAccepted,
				error: failures(GenerateRejected),
			}),
		),
	);
