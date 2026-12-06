import { Schema, type Effect } from "effect";
export const BUILD_ISSUE_CODES = [
	"missing_field",
	"invalid_type",
	"invalid_enum",
	"invalid_color",
	"disconnected_graph",
	"unknown_edit_target",
	"invalid_edit",
	"composite_initial_defaulted",
	"gantt_schedule_conflict",
	"request_too_large",
	"generic_label",
	"label_too_long",
	"quality_below_threshold",
	"render_failed",
	"png_unavailable",
	"text_overflow",
	"arrow_binding_invalid",
	"arrow_overlap",
	"export_invalid_scene",
	"storage_read_failed",
	"storage_write_failed",
	"unsupported_artifact_format",
	"patch_source_unavailable",
	"unknown_patch_target",
	"unsupported_patch_operation",
	"patch_preserve_connectivity_failed",
	"patch_output_invalid",
	"duplicate_element_id",
	"duplicate_layer_id",
	"invalid_canvas_binding",
	"invalid_canvas_composition",
	"invalid_canvas_geometry",
	"invalid_polygon",
	"canvas_limit_exceeded",
	"invalid_z_order",
	"unknown_layout_target",
	"unknown_icon",
	"invalid_canvas_icon",
	"reference_resolved",
	"icon_dropped",
	"icon_filled",
	"icon_possible",
] as const;

export const BuildIssueCodeSchema = Schema.Literals(BUILD_ISSUE_CODES);

export type BuildIssueCode = string;

export const BuildIssueKindSchema = Schema.Literals([
	"request",
	"diagram",
	"node",
	"edge",
	"group",
	"lane",
	"element",
	"layer",
	"artifact",
]);

export const BuildIssueStageSchema = Schema.Literals([
	"input",
	"canvas",
	"flowchart",
	"mindmap",
	"quality",
	"render",
	"export",
	"storage",
	"coverage",
]);

export const BuildIssueRef = Schema.Struct({
	kind: BuildIssueKindSchema,
	id: Schema.optionalKey(Schema.NonEmptyString),
	path: Schema.optionalKey(Schema.NonEmptyString),
}).annotate({ identifier: undefined });

export interface BuildIssueRef extends Schema.Schema.Type<typeof BuildIssueRef> {}

export const BuildIssue = Schema.Struct({
	code: Schema.String,
	/** info notes report what a build did for the caller; nothing to fix. */
	severity: Schema.Literals(["error", "warning", "info"]),
	stage: BuildIssueStageSchema,
	ref: Schema.optionalKey(BuildIssueRef),
	message: Schema.NonEmptyString,
	hint: Schema.NonEmptyString,
}).annotate({ identifier: undefined });

export interface BuildIssue extends Schema.Schema.Type<typeof BuildIssue> {}

/** Accepted warning codes remain decodable by the released CLI. Rejected diagnostics are open. */
export const PublishedBuildIssue = BuildIssue.mapFields((fields) => ({
	...fields,
	code: BuildIssueCodeSchema,
}));

export interface DiagramCounts {
	readonly nodeCount: number;
	readonly edgeCount: number;
	readonly nodeNoun?: string;
	readonly edgeNoun?: string;
}

export interface QualityCheck {
	readonly code: string;
	readonly passed: boolean;
	readonly severity: "error" | "warning";
	readonly message: string;
	readonly refs: BuildIssueRef[];
}

export interface QualityReport {
	readonly accepted: boolean;
	readonly score: number;
	readonly threshold: number;
	readonly summary: { readonly nodeCount: number; readonly edgeCount: number };
	readonly checks: QualityCheck[];
}

export const QualityCheckSchema = Schema.Struct({
	code: Schema.String,
	passed: Schema.Boolean,
	severity: Schema.Literals(["error", "warning"]),
	message: Schema.String,
	refs: Schema.Array(BuildIssueRef).pipe(Schema.mutable),
});

export const QualityReportSchema = Schema.Struct({
	accepted: Schema.Boolean,
	score: Schema.Number,
	threshold: Schema.Number,
	summary: Schema.Struct({
		nodeCount: Schema.Number,
		edgeCount: Schema.Number,
	}),
	checks: Schema.Array(QualityCheckSchema).pipe(Schema.mutable),
});

import {
	BuildArtifactFormatSchema,
	InlineArtifactFormatSchema,
	type ArtifactBundle,
	type PartialArtifactBundle,
} from "@sketchi/drawing/artifacts";
/** The export choices the common artifact workflow actually needs. */
export const BuildOptions = Schema.Struct({
	artifactFormats: Schema.optionalKey(
		Schema.Array(BuildArtifactFormatSchema).pipe(Schema.mutable).check(Schema.isMinLength(1)),
	),
	inlineArtifacts: Schema.optionalKey(
		Schema.Array(InlineArtifactFormatSchema).pipe(Schema.mutable),
	),
	minQualityScore: Schema.optionalKey(
		Schema.Number.check(Schema.isFinite(), Schema.isBetween({ minimum: 0, maximum: 10 })),
	),
});
export interface BuildOptions extends Schema.Schema.Type<typeof BuildOptions> {}

import { type CanvasSpec } from "@sketchi/drawing";

export interface BuildDelivery {
	readonly requestId?: string;
	readonly options?: BuildOptions;
	readonly provenance?: ArtifactBundle["provenance"];
	readonly document?: unknown;
}
/** The existing export/store workflow and ID source, supplied by the real host. */
export interface ArtifactBuildCapabilities<R> {
	readonly createId: (kind: "build") => string;
	readonly exportScene: (
		scene: CanvasSpec,
		delivery: BuildDelivery,
	) => Effect.Effect<
		{ readonly artifact: ArtifactBundle; readonly issues: BuildIssue[] },
		{
			readonly status: "limit_exceeded" | "export_failed" | "storage_failed";
			readonly partial?: PartialArtifactBundle;
			readonly issues: BuildIssue[];
		},
		R
	>;
}

export function qualityIssues(quality: QualityReport): BuildIssue[] {
	return quality.checks.map((check) => ({
		code: buildIssueCodeFromString(check.code),
		severity: check.severity,
		stage: "quality",
		message: check.message,
		hint:
			check.severity === "error"
				? "Repair the structural issue and call buildFlowchart again."
				: "Improve the labels or scope before styling the artifact.",
	}));
}

function buildIssueCodeFromString(value: string): BuildIssueCode {
	if (value === "generic_label" || value === "label_too_long" || value === "disconnected_graph") {
		return value;
	}
	return "quality_below_threshold";
}
