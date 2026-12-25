import { Schema } from "effect";
import { CanvasValidationIssue } from "@sketchi/drawing";
import { ArtifactBundleSchema, PartialArtifactBundleSchema } from "@sketchi/drawing/artifacts";
import { BuildOptions } from "./artifact-delivery";
import { BuildIssue, BuildIssueCodeSchema } from "./build-issue";
import { QualityReportSchema } from "./quality-report";

const FamilyInvalidStatus = Schema.Literals([
	"invalid_flowchart",
	"invalid_mindmap",
	"invalid_sequence",
	"invalid_timeline",
	"invalid_chart",
	"invalid_state_machine",
	"invalid_gantt",
	"invalid_er_diagram",
	"invalid_class_diagram",
	"invalid_org_chart",
	"invalid_venn_diagram",
	"invalid_journey",
	"invalid_sankey",
	"invalid_wireframe",
	"invalid_quadrant_chart",
]);
export type FamilyInvalidStatus = typeof FamilyInvalidStatus.Type;
export const isFamilyInvalidStatus = Schema.is(FamilyInvalidStatus);

const requestId = Schema.optionalKey(Schema.NonEmptyString);

function buildResults<
	N,
	const S extends FamilyInvalidStatus,
	P extends Schema.Codec<BuildIssue>,
>(family: {
	readonly normalized: Schema.Codec<N, unknown>;
	readonly issueCodes: Schema.Codec<string>;
	readonly publishedIssues: P;
	readonly invalidStatuses: readonly S[];
}) {
	const context = Schema.Struct({
		buildId: Schema.optionalKey(Schema.String),
		requestId: Schema.optionalKey(Schema.String),
		normalizedSpec: Schema.optionalKey(family.normalized),
		quality: Schema.optionalKey(QualityReportSchema),
		partial: Schema.optionalKey(PartialArtifactBundleSchema),
	});
	const rejected = Schema.Struct({
		ok: Schema.Literal(false),
		status: Schema.Literals([
			"invalid_input",
			...family.invalidStatuses,
			"quality_failed",
			"limit_exceeded",
			"render_failed",
			"export_failed",
			"storage_failed",
		]),
		...context.fields,
		issues: Schema.Array(
			BuildIssue.mapFields((fields) => ({
				...fields,
				code: Schema.Union([BuildIssueCodeSchema, family.issueCodes]),
			})),
		).pipe(Schema.mutable),
	});
	const accepted = Schema.Struct({
		ok: Schema.Literal(true),
		status: Schema.Literal("accepted"),
		buildId: Schema.String,
		requestId,
		normalizedSpec: family.normalized,
		quality: QualityReportSchema,
		artifact: ArtifactBundleSchema,
		issues: Schema.Array(family.publishedIssues).pipe(Schema.mutable),
	});
	return { context, accepted, rejected, result: Schema.Union([accepted, rejected]) };
}

export const AnyFamilyBuildResult = buildResults({
	normalized: Schema.Unknown,
	issueCodes: Schema.String,
	publishedIssues: BuildIssue,
	invalidStatuses: FamilyInvalidStatus.literals,
}).result;

export function familyBuildContracts<
	D,
	N,
	E,
	const S extends FamilyInvalidStatus,
	T extends Schema.Top,
	P extends Schema.Codec<BuildIssue>,
	const Name extends string,
>(contracts: {
	readonly name: Name;
	readonly document: Schema.Codec<D, unknown>;
	readonly normalized: Schema.Codec<N, unknown>;
	readonly tool: T;
	readonly requestText?: Schema.Codec<string>;
	readonly error: Schema.Codec<E, unknown>;
	readonly issueCodes: Schema.Codec<string>;
	readonly publishedIssues: P;
	readonly invalidStatus: S;
}) {
	const fields = {
		requestId,
		spec: contracts.document,
		options: Schema.optionalKey(BuildOptions),
	};
	const request = contracts.requestText
		? Schema.Struct({ ...fields, request: Schema.optionalKey(contracts.requestText) })
		: Schema.Struct(fields);
	const { context, accepted, rejected, result } = buildResults({
		normalized: contracts.normalized,
		issueCodes: contracts.issueCodes,
		publishedIssues: contracts.publishedIssues,
		invalidStatuses: [contracts.invalidStatus],
	});
	const reason = Schema.TaggedUnion({
		Input: { error: Schema.declare(Schema.isSchemaError) },
		Document: { error: contracts.error },
		Quality: { quality: QualityReportSchema },
		Render: { cause: Schema.Defect() },
		Scene: { issues: Schema.Array(CanvasValidationIssue) },
		Delivery: {
			status: Schema.Literals(["limit_exceeded", "export_failed", "storage_failed"]),
			issues: rejected.fields.issues,
		},
	});
	return {
		name: contracts.name,
		document: contracts.document,
		tool: contracts.tool,
		request,
		toolInput: Schema.Struct({ requestId, spec: contracts.tool }),
		input: Schema.Struct({ ...request.fields, spec: contracts.tool }),
		accepted,
		rejected,
		result,
		context,
		reason,
	};
}
