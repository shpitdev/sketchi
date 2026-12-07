import { Schema } from "effect";

import { BuildIssueRef, type BuildIssue, type BuildIssueCode } from "./build-issue";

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

const QualityCheckSchema = Schema.Struct({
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
