import { type BuildIssue } from "../build/build-issue";
import { canvasValidationIssues } from "../build/canvas-issues";

import {
	CANVAS_LIMITS,
	CanvasSpec,
	getCanvasValidationIssues,
	type CanvasValidationIssue,
} from "@sketchi/drawing";
import { Effect, Predicate, Result, Schema } from "effect";

import { ArtifactStorage, storageIssue } from "../artifacts/artifact-storage";
import { boundary, type CodeModeWorkflowEffect } from "../build/operation-metrics";
import {
	exportAndStoreScene,
	requestedFormats,
	requestedInlineFormats,
	scenePartial,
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
import { runFamilyBuild } from "../build/run-family-build";
import { isCanonicalDocumentType } from "../build/build-document";
import { buildResponse, type BuildRejection } from "../build/define-family-build";
import {
	familyForType,
	type CanonicalDiagramDocument,
	type CanonicalValidationError,
	type FamilyBuildResult,
} from "../family-registry";
import { type CanvasInput } from "../canvas/canvas-input";
import {
	canvasExportIssues,
	normalizeCanvasInput,
	serializedCanvasLimitIssue,
} from "../canvas/normalize-canvas";
import {
	ApplyDiagramPatchRejected,
	ApplyDiagramPatchRequest,
	DIAGRAM_PATCH_OPERATION_NAMES,
	type ApplyDiagramPatchResult,
} from "./patch-schemas";
import { applyPatchOperation, sameConnectivity, sourceConnectivity } from "./patch-operations";
import { renamedDocument } from "./renamed-document";

const ApplyDiagramPatchFailure = workflowFailure(
	"ApplyDiagramPatchFailure",
	ApplyDiagramPatchRejected.fields.status,
	ApplyDiagramPatchRejected.mapFields(({ ok, status, ...context }) => ({
		...context,
		...FailureContextSchema.fields,
	})),
);

function isPatchOperationNamePath(path: string): boolean {
	return /^operations\.\[\d+\]\.op$/.test(path);
}

function hintForContractIssue(path: string): string {
	if (isPatchOperationNamePath(path)) {
		return [
			`Use one of: ${DIAGRAM_PATCH_OPERATION_NAMES.join(", ")}.`,
			"For label edits, use replaceText with selector plus text.",
		].join(" ");
	}

	if (path === "source") {
		return "Pass source: { artifactId } from an accepted build or patch, or source: { scene } for inline Sketchi scene patching.";
	}

	return `Fix ${path} so it matches the Code Mode API contract.`;
}

function patchInputIssues(error: Schema.SchemaError): BuildIssue[] {
	return inputIssues(formatContractSchemaError(error), hintForContractIssue, (path) =>
		isPatchOperationNamePath(path) ? "unsupported_patch_operation" : undefined,
	);
}

/** A patched scene that no longer validates is the caller's patch to repair, not a rebuild. */
function patchRepairHint(validationIssue: CanvasValidationIssue): string {
	switch (validationIssue.code) {
		case "label_overflow":
			return "Use shorter text that fits the node. A patch of only replaceText on mindmap topics, org-chart names, or sequence participants and messages lays the diagram out again.";
		case "limit_exceeded":
			return "Patch a smaller scene: remove elements or split the diagram.";
		default:
			return "Change the patch so the referenced element stays valid.";
	}
}

/**
 * A rebuild that failed on our side: storage, a renderer crash or a PNG renderer. Anything else is
 * a rename the family or its layout refuses, which then patches the scene as before.
 */
function rebuildFault(
	rejected: Extract<FamilyBuildResult, { ok: false }>,
): "storage_failed" | "export_failed" | undefined {
	if (rejected.status === "storage_failed") return "storage_failed";
	return rejected.issues.some((entry) => entry.code === "render_failed")
		? "export_failed"
		: undefined;
}

const RawInlinePatchInput = Schema.Struct({
	source: Schema.Struct({ scene: Schema.Unknown }),
});

interface PatchSource {
	readonly scene: CanvasInput;
	readonly sourceArtifactId?: string;
	/** The family document an accepted artifact was built from; flowcharts never get here. */
	readonly document?: CanonicalDiagramDocument;
}

function cloneScene(scene: CanvasInput): CanvasInput {
	return structuredClone(scene);
}

/**
 * The family document an artifact was built from: "flowchart" for a flowchart or a document
 * whose type cannot be read, neither of which is patched; undefined for another family's
 * document that does not decode, which then patches the scene.
 */
const storedDocument = Effect.fn("codeMode.patch.readDocument")(function* (artifactId: string) {
	const store = yield* ArtifactStorage;
	const stored = yield* store.read(artifactId, "document").pipe(
		Effect.mapError((error) =>
			ApplyDiagramPatchFailure.new({
				status: "storage_failed",
				context: { issues: [storageIssue(error.message, "storage_read_failed")] },
			}),
		),
	);
	const data = Predicate.isObject(stored?.data) ? stored.data : undefined;
	const type = data?.["type"];
	// Without a readable type the artifact may be a flowchart, which is never patched.
	if (!data || type === "flowchart" || !isCanonicalDocumentType(type)) return "flowchart" as const;
	const decoded: Effect.Effect<
		CanonicalDiagramDocument,
		Schema.SchemaError | CanonicalValidationError
	> = familyForType(type).decodeDocument(data["spec"]);
	const document = yield* Effect.result(decoded);
	return Result.isSuccess(document) ? document.success : undefined;
});

const resolvePatchSource = Effect.fn("codeMode.patch.resolveSource")(function* (
	input: ApplyDiagramPatchRequest,
) {
	if ("scene" in input.source) {
		const inline: PatchSource = { scene: cloneScene(input.source.scene) };
		return inline;
	}

	const store = yield* ArtifactStorage;
	const manifest = yield* store.readManifest(input.source.artifactId).pipe(
		Effect.mapError((error) =>
			ApplyDiagramPatchFailure.new({
				status: "storage_failed",
				context: {
					issues: [storageIssue(error.message, "storage_read_failed")],
				},
			}),
		),
	);
	if (
		!manifest ||
		manifest.artifactId !== input.source.artifactId ||
		!manifest.formats.some((format) => format.format === "scene")
	) {
		return yield* ApplyDiagramPatchFailure.new({
			status: "source_unavailable",
			context: {
				issues: [
					issue({
						code: "patch_source_unavailable",
						stage: "storage",
						ref: { kind: "artifact", id: input.source.artifactId },
						message: `Artifact "${input.source.artifactId}" does not have a valid source manifest.`,
						hint: "Rebuild with the appropriate build operation and patch the accepted artifact id.",
					}),
				],
			},
		});
	}

	// A flowchart is changed through its document, so its drawing is never patched.
	const document = manifest.formats.some((format) => format.format === "document")
		? yield* storedDocument(input.source.artifactId)
		: undefined;
	if (document === "flowchart") {
		return yield* ApplyDiagramPatchFailure.new({
			status: "unsupported_operation",
			context: {
				issues: [
					issue({
						code: "unsupported_patch_operation",
						stage: "input",
						ref: { kind: "artifact", id: input.source.artifactId },
						message: `Artifact "${input.source.artifactId}" is a flowchart, which is not patched.`,
						hint: "Change it with sketchi.editFlowchart({ artifactId, edits }): colors, shapes, labels and steps are all edits.",
					}),
				],
			},
		});
	}

	const artifact = yield* store.read(input.source.artifactId, "scene").pipe(
		Effect.mapError((error) =>
			ApplyDiagramPatchFailure.new({
				status: "storage_failed",
				context: {
					issues: [storageIssue(error.message, "storage_read_failed")],
				},
			}),
		),
	);
	if (!artifact) {
		return yield* ApplyDiagramPatchFailure.new({
			status: "source_unavailable",
			context: {
				issues: [
					issue({
						code: "patch_source_unavailable",
						stage: "storage",
						ref: { kind: "artifact", id: input.source.artifactId },
						message: `Scene artifact "${input.source.artifactId}" is not available.`,
						hint: "Call buildFlowchart or buildMindmap first, then patch the accepted artifact id.",
					}),
				],
			},
		});
	}

	const parsed = Schema.decodeUnknownResult(CanvasSpec, {
		errors: "all",
		reportInput: true,
	})(artifact.data);
	if (!Result.isSuccess(parsed)) {
		return yield* ApplyDiagramPatchFailure.new({
			status: "source_unavailable",
			context: {
				issues: [
					issue({
						code: "patch_source_unavailable",
						stage: "storage",
						ref: { kind: "artifact", id: input.source.artifactId },
						message: `Scene artifact "${input.source.artifactId}" could not be decoded.`,
						hint: "Rebuild with the appropriate build operation and patch the new artifact.",
					}),
				],
			},
		});
	}

	const stored: PatchSource = {
		scene: cloneScene(parsed.success),
		sourceArtifactId: input.source.artifactId,
		...(document ? { document } : {}),
	};
	return stored;
});

const applyDiagramPatchWorkflow = Effect.fn("codeMode.applyDiagramPatch.workflow")(function* (
	input: unknown,
) {
	const raw = Schema.decodeUnknownResult(RawInlinePatchInput)(input);
	const rawIssue = Result.isSuccess(raw)
		? serializedCanvasLimitIssue(raw.success.source.scene, "source.scene")
		: undefined;
	if (rawIssue) {
		return yield* ApplyDiagramPatchFailure.new({
			status: "invalid_input",
			context: { issues: [rawIssue] },
		});
	}
	const parsed = Schema.decodeUnknownResult(ApplyDiagramPatchRequest, {
		errors: "all",
		reportInput: true,
	})(input);
	if (!Result.isSuccess(parsed)) {
		return yield* ApplyDiagramPatchFailure.new({
			status: "invalid_input",
			context: {
				issues: patchInputIssues(parsed.failure),
			},
		});
	}

	const environment = yield* BuildRuntimeEnvironment;

	const request = parsed.success;
	const patchId = yield* Effect.sync(() => environment.createId("patch"));
	const baseContext = {
		patchId,
		...responseRequestId(request.requestId),
	};

	const source = yield* resolvePatchSource(request).pipe(
		Effect.mapError((error) =>
			ApplyDiagramPatchFailure.new({
				status: error.status,
				context: { ...baseContext, ...error.context },
			}),
		),
	);
	const sourceContext = {
		...baseContext,
		...(source.sourceArtifactId ? { sourceArtifactId: source.sourceArtifactId } : {}),
	};
	const scene = source.scene;
	const renamed = source.document && renamedDocument(source.document, scene, request.operations);
	if (renamed) {
		const built = yield* buildResponse(
			runFamilyBuild<FamilyBuildResult, BuildRejection<FamilyBuildResult>>(
				familyForType(renamed.type).build,
				{
					spec: renamed.spec,
					// The caller chose the text; the source already passed its quality bar.
					options: {
						minQualityScore: 0,
						...(request.options?.artifactFormats
							? { artifactFormats: request.options.artifactFormats }
							: {}),
						...(request.options?.inlineArtifacts
							? { inlineArtifacts: request.options.inlineArtifacts }
							: {}),
					},
					...(request.requestId ? { requestId: request.requestId } : {}),
				},
				source.sourceArtifactId
					? { provenance: { sourceArtifactId: source.sourceArtifactId } }
					: undefined,
			),
		);
		if (built.ok)
			return {
				ok: true,
				status: "accepted",
				...sourceContext,
				artifact: built.artifact,
				issues: built.issues,
			} satisfies Extract<ApplyDiagramPatchResult, { ok: true }>;
		const fault = rebuildFault(built);
		if (fault) {
			return yield* ApplyDiagramPatchFailure.new({
				status: fault,
				context: {
					...sourceContext,
					...(built.partial ? { partial: built.partial } : {}),
					issues: built.issues,
				},
			});
		}
	}
	let sourceLimits: CanvasValidationIssue[];
	// Count limits must hold even when malformed geometry cannot normalize.
	if (scene.elements.length > CANVAS_LIMITS.maxElements) {
		sourceLimits = [
			{
				code: "limit_exceeded",
				message: `Canvas has ${scene.elements.length} elements, more than the ${CANVAS_LIMITS.maxElements} it may hold.`,
				path: "elements",
			},
		];
	} else {
		const normalizedSource = normalizeCanvasInput(scene);
		sourceLimits = normalizedSource
			? getCanvasValidationIssues(normalizedSource).filter(
					(entry) => entry.code === "limit_exceeded",
				)
			: [];
	}
	if (sourceLimits.length > 0) {
		return yield* ApplyDiagramPatchFailure.new({
			status: "invalid_input",
			context: {
				...sourceContext,
				issues: canvasValidationIssues(sourceLimits, patchRepairHint),
			},
		});
	}
	const beforeConnectivity = sourceConnectivity(scene);
	let patchIssues: BuildIssue[] = [];
	for (const operation of request.operations) {
		patchIssues = applyPatchOperation(scene, operation);
		if (patchIssues.length > 0) break;
	}
	if (patchIssues.length > 0) {
		return yield* ApplyDiagramPatchFailure.new({
			status:
				patchIssues[0]?.code === "unknown_patch_target"
					? "target_not_found"
					: "unsupported_operation",
			context: { ...sourceContext, issues: patchIssues },
		});
	}

	if (request.options?.preserveConnectivity !== false) {
		const afterConnectivity = sourceConnectivity(scene);
		if (!sameConnectivity(beforeConnectivity, afterConnectivity)) {
			return yield* ApplyDiagramPatchFailure.new({
				status: "connectivity_changed",
				context: {
					...sourceContext,
					issues: [
						issue({
							code: "patch_preserve_connectivity_failed",
							stage: "flowchart",
							ref: { kind: "diagram", id: scene.diagramId },
							message: "Patch changed the diagram edge connectivity.",
							hint: "Use buildFlowchart for process-graph structure or buildMindmap for hierarchy structure.",
						}),
					],
				},
			});
		}
	}

	const renderedScene = normalizeCanvasInput(scene);
	if (!renderedScene) {
		return yield* ApplyDiagramPatchFailure.new({
			status: "invalid_canvas",
			context: {
				...sourceContext,
				issues: [
					issue({
						code: "invalid_canvas_geometry",
						stage: "canvas",
						ref: { kind: "diagram", id: scene.diagramId },
						message: "Patched scene has an invalid point list.",
						hint: "Give lines and connectors at least two points and polygons at least three.",
					}),
				],
			},
		});
	}

	const embedded = yield* embedSceneIcons(
		renderedScene,
		yield* catalogForRequest(environment.icons, environment.communityIcons, renderedScene.elements),
	);
	const patchedScene = embedded.scene;
	const structuralIssues = getCanvasValidationIssues(patchedScene);
	if (structuralIssues.length > 0) {
		return yield* ApplyDiagramPatchFailure.new({
			status: structuralIssues.some((entry) => entry.code === "limit_exceeded")
				? "limit_exceeded"
				: "invalid_canvas",
			context: {
				...sourceContext,
				partial: scenePartial(patchedScene),
				issues: [...embedded.issues, ...canvasValidationIssues(structuralIssues, patchRepairHint)],
			},
		});
	}

	const exportContext = {
		...sourceContext,
		partial: scenePartial(patchedScene),
	};
	const exported = yield* exportAndStoreScene({
		scene: patchedScene,
		formats: requestedFormats(request.options),
		inlineFormats: requestedInlineFormats(request.options),
		...(request.requestId ? { requestId: request.requestId } : {}),
		validationIssues: canvasExportIssues,
		...(source.sourceArtifactId
			? { provenance: { sourceArtifactId: source.sourceArtifactId } }
			: {}),
	}).pipe(
		Effect.mapError((error) =>
			ApplyDiagramPatchFailure.new({
				// The patched scene does not export: the caller's patch to repair, not a server fault.
				status: error._tag === "ArtifactSceneInvalid" ? "invalid_canvas" : error.status,
				context: {
					...(error.status === "export_failed" ? exportContext : sourceContext),
					issues: error.issues,
				},
			}),
		),
	);

	return {
		ok: true,
		status: "accepted",
		patchId,
		...responseRequestId(request.requestId),
		...(source.sourceArtifactId ? { sourceArtifactId: source.sourceArtifactId } : {}),
		artifact: exported.artifact,
		issues: [...embedded.issues, ...exported.issues],
	} satisfies Extract<ApplyDiagramPatchResult, { ok: true }>;
});

export const applyDiagramPatch: (
	input: unknown,
) => CodeModeWorkflowEffect<ApplyDiagramPatchResult> = boundary(
	"applyDiagramPatch",
	applyDiagramPatchWorkflow,
	failureResult,
);
