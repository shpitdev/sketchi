import { CanvasSpec } from "@sketchi/drawing";
import { formatContractSchemaError } from "@sketchi/diagrams/build/request-issues";
import { type BuildIssue } from "@sketchi/diagrams/build/build-issue";

import { ArtifactStorage, BuildRuntimeEnvironment } from "@sketchi/diagrams/build";
import { isFamilyInvalidStatus } from "@sketchi/diagrams/family-registry";
import { ExcalidrawFile } from "@sketchi/drawing/excalidraw";
import { Effect, type Schema } from "effect";

import { type PatchedDiagramArtifacts } from "./contracts";
import { decodeOr } from "./document";
import { CliBuildError, CliStorageError, CliValidationError } from "./errors";

const INLINE_FORMATS: Array<"scene" | "excalidraw"> = ["scene", "excalidraw"];

/** Bind the offline artifact contract and the services captured by the layer. */
export const withCodeMode = Effect.fn("sketchi.cli.codeMode.with")(function* <A, E, R>(
	artifactStorage: typeof ArtifactStorage.Service,
	environment: typeof BuildRuntimeEnvironment.Service,
	operation: (options: {
		readonly artifactFormats: typeof INLINE_FORMATS;
		readonly inlineArtifacts: typeof INLINE_FORMATS;
	}) => Effect.Effect<A, E, R>,
) {
	return yield* operation({
		artifactFormats: [...INLINE_FORMATS],
		inlineArtifacts: [...INLINE_FORMATS],
	}).pipe(
		Effect.provideService(ArtifactStorage, artifactStorage),
		Effect.provideService(BuildRuntimeEnvironment, environment),
	);
});

export function codeModeFailure(
	result: {
		readonly status: string;
		readonly issues: ReadonlyArray<BuildIssue>;
	},
	operation: "build" | "patch",
): CliBuildError | CliStorageError | CliValidationError {
	const first = result.issues[0];
	const message =
		first?.message ??
		`Code Mode${operation === "patch" ? " patch" : ""} failed with ${result.status}.`;
	const hint =
		first?.hint ??
		(operation === "patch"
			? "Repair the patch request and retry."
			: "Repair the document and retry.");
	const details = result.issues.map(
		(issue) => `${issue.code}${issue.ref?.path ? ` (${issue.ref.path})` : ""}: ${issue.message}`,
	);
	const validation =
		operation === "patch"
			? [
					"invalid_input",
					"target_not_found",
					"unsupported_operation",
					"connectivity_changed",
				].includes(result.status)
			: ["invalid_input", "quality_failed"].includes(result.status) ||
				isFamilyInvalidStatus(result.status);
	if (validation) return CliValidationError.make({ message, hint, details });
	if (result.status === "storage_failed")
		return CliStorageError.make({
			code: "storage_commit_failed",
			message,
			hint,
		});
	return CliBuildError.make({ status: result.status, message, hint, details });
}

/** Decode the scene and Excalidraw artifacts Code Mode returned inline. */
export const decodeInlineArtifacts = Effect.fn("sketchi.cli.codeMode.decodeArtifacts")(function* (
	artifact: {
		readonly formats: ReadonlyArray<{
			readonly format: string;
			readonly inline?: unknown;
		}>;
	},
	operation: "build" | "patch",
) {
	const patched = operation === "patch" ? "patched " : "";
	const hint =
		operation === "patch"
			? "Inspect the Code Mode patch/export boundary."
			: "Inspect the Code Mode build/export boundary.";
	const inline = (format: "scene" | "excalidraw") => {
		const ref = artifact.formats.find((candidate) => candidate.format === format);
		if (ref?.inline !== undefined) return Effect.succeed(ref.inline);
		return Effect.fail(
			CliBuildError.make({
				status: "missing_inline_artifact",
				message: `Code Mode did not return the ${patched}${format} artifact inline.`,
				hint:
					operation === "patch"
						? "Retry the offline patch with the required artifact formats."
						: "Rebuild the document with the required offline artifact formats.",
				details: [format],
			}),
		);
	};
	const invalid = (status: string, label: string) => (error: Schema.SchemaError) =>
		CliBuildError.make({
			status,
			message: `Code Mode returned an invalid ${patched}${label} artifact.`,
			hint,
			details: formatContractSchemaError(error).issues.map((issue) => issue.message),
		});
	const scene = yield* decodeOr(
		CanvasSpec,
		invalid("invalid_scene_artifact", "scene"),
	)(yield* inline("scene"));
	const excalidraw = yield* decodeOr(
		ExcalidrawFile,
		invalid("invalid_excalidraw_artifact", "Excalidraw"),
	)(yield* inline("excalidraw"));
	return { scene, excalidraw } satisfies PatchedDiagramArtifacts;
});
