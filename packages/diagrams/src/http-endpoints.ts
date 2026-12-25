import { Array as Arr, Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

import { CANVAS_LIMITS } from "@sketchi/drawing";

import {
	EditFlowchartAccepted,
	EditFlowchartRejected,
	EditFlowchartRequest,
} from "./build/edit-flowchart-schemas";
import { getArtifactEndpoint } from "./artifacts/get-artifact-endpoint";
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
import { families, type DiagramFamily } from "./family-registry";
import { GenerateAccepted, GenerateRejected, GenerateRequest } from "./generate-schemas";
import { failures } from "./http-failures";

export const MAX_BUILD_REQUEST_BYTES = 256 * 1024;
export const MAX_CANVAS_REQUEST_BYTES = CANVAS_LIMITS.maxSerializedBytes + 64 * 1024;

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
			getArtifactEndpoint,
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
