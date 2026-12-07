import { canvasValidationIssues } from "../build/canvas-issues";

import { compileCanvasSpec, getCanvasValidationIssues } from "@sketchi/drawing";
import { Effect, Result, Schema } from "effect";

import { boundary, type CodeModeWorkflowEffect } from "../build/operation-metrics";
import {
	exportAndStoreScene,
	requestedFormats,
	requestedInlineFormats,
	scenePartial,
	withoutIconAssets,
} from "../artifacts/store-scene-exports";
import { catalogForRequest, embedSceneIcons } from "../icons/node-logos";
import {
	failureResult,
	FailureContextSchema,
	responseRequestId,
	workflowFailure,
} from "../build/operation-failure";
import { issue } from "../build/build-issue";
import { formatContractSchemaError, inputIssues } from "../build/request-issues";
import { BuildRuntimeEnvironment } from "../build/host-environment";
import {
	CreateCanvasRejected,
	CreateCanvasRequest,
	type CreateCanvasResult,
} from "./create-canvas-schemas";
import {
	canvasExportIssues,
	normalizeCanvasInput,
	serializedCanvasLimitIssue,
	undrawableCanvasIconIssues,
} from "./normalize-canvas";

const CreateCanvasFailure = workflowFailure(
	"CreateCanvasFailure",
	CreateCanvasRejected.fields.status,
	CreateCanvasRejected.mapFields(({ ok, status, ...context }) => ({
		...context,
		...FailureContextSchema.fields,
	})),
);

const RawCreateCanvasInput = Schema.Struct({
	spec: Schema.Unknown,
	requestId: Schema.optionalKey(Schema.Unknown),
});

const createCanvasWorkflow = Effect.fn("codeMode.createCanvas.workflow")(function* (
	input: unknown,
) {
	const environment = yield* BuildRuntimeEnvironment;
	const buildId = yield* Effect.sync(() => environment.createId("build"));
	const raw = Schema.decodeUnknownResult(RawCreateCanvasInput)(input);
	const rawInput = Result.isSuccess(raw)
		? {
				spec: raw.success.spec,
				requestId: Schema.is(Schema.String)(raw.success.requestId)
					? raw.success.requestId
					: undefined,
			}
		: undefined;
	if (rawInput) {
		const rawIssue = serializedCanvasLimitIssue(rawInput.spec, "spec");
		if (rawIssue) {
			return yield* CreateCanvasFailure.new({
				status: rawIssue.code === "canvas_limit_exceeded" ? "limit_exceeded" : "invalid_input",
				context: {
					buildId,
					...responseRequestId(rawInput.requestId),
					issues: [rawIssue],
				},
			});
		}
	}
	const parsed = Schema.decodeUnknownResult(CreateCanvasRequest, {
		errors: "all",
		reportInput: true,
	})(input);
	if (!Result.isSuccess(parsed)) {
		return yield* CreateCanvasFailure.new({
			status: "invalid_input",
			context: {
				issues: inputIssues(formatContractSchemaError(parsed.failure)),
			},
		});
	}

	const request = parsed.success;
	const baseContext = {
		buildId,
		...responseRequestId(request.requestId),
	};
	const normalized = normalizeCanvasInput(request.spec);
	if (!normalized) {
		return yield* CreateCanvasFailure.new({
			status: "invalid_canvas",
			context: {
				...baseContext,
				issues: [
					issue({
						code: "invalid_canvas_geometry",
						stage: "canvas",
						ref: { kind: "request", path: "spec.elements" },
						message: "CanvasSpec contains an invalid point list.",
						hint: "Provide at least two points for lines/connectors and three points for polygons.",
					}),
				],
			},
		});
	}

	const inputLimits = getCanvasValidationIssues(normalized).filter(
		(entry) => entry.code === "limit_exceeded",
	);
	if (inputLimits.length > 0) {
		return yield* CreateCanvasFailure.new({
			status: "limit_exceeded",
			context: {
				...baseContext,
				issues: canvasValidationIssues(inputLimits),
			},
		});
	}
	const compiled = yield* embedSceneIcons(
		compileCanvasSpec(normalized),
		yield* catalogForRequest(environment.icons, environment.communityIcons, normalized),
	);
	const embedded = {
		...compiled,
		issues: [...undrawableCanvasIconIssues(request.spec), ...compiled.issues],
	};
	const scene = embedded.scene;
	const normalizedSpec = withoutIconAssets(scene);
	const validationIssues = getCanvasValidationIssues(scene);
	if (validationIssues.length > 0) {
		const issues = canvasValidationIssues(validationIssues);
		return yield* CreateCanvasFailure.new({
			status: issues.some((entry) => entry.code === "canvas_limit_exceeded")
				? "limit_exceeded"
				: "invalid_canvas",
			context: {
				...baseContext,
				normalizedSpec,
				issues: [...embedded.issues, ...issues],
			},
		});
	}

	const exportContext = {
		...baseContext,
		normalizedSpec,
		partial: scenePartial(scene),
	};
	const exported = yield* exportAndStoreScene({
		scene,
		formats: requestedFormats(request.options),
		inlineFormats: requestedInlineFormats(request.options),
		...(request.requestId ? { requestId: request.requestId } : {}),
		validationIssues: canvasExportIssues,
	}).pipe(
		Effect.mapError((error) =>
			CreateCanvasFailure.new({
				// The caller's canvas does not export: theirs to repair, not a server fault.
				status: error._tag === "ArtifactSceneInvalid" ? "invalid_canvas" : error.status,
				context: {
					...exportContext,
					issues: error.issues,
				},
			}),
		),
	);

	return {
		ok: true,
		status: "accepted",
		buildId,
		...responseRequestId(request.requestId),
		normalizedSpec,
		artifact: exported.artifact,
		issues: [...embedded.issues, ...exported.issues],
	} satisfies Extract<CreateCanvasResult, { ok: true }>;
});

export const createCanvas: (input: unknown) => CodeModeWorkflowEffect<CreateCanvasResult> =
	boundary("createCanvas", createCanvasWorkflow, failureResult);
