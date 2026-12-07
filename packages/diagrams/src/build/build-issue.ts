import { Schema } from "effect";
const BUILD_ISSUE_CODES = [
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

const BuildIssueKindSchema = Schema.Literals([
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

const BuildIssueStageSchema = Schema.Literals([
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
