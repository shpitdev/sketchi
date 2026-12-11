import { type ArtifactBundle, type PartialArtifactBundle } from "@sketchi/drawing/artifacts";
import { Array as Arr, Equal, Option as Opt, Predicate, Schema } from "effect";
import { BuildIssue } from "../build/build-issue";

const ArtifactFormatReference = Schema.Struct({
	expiresAt: Schema.optionalKey(Schema.String),
	format: Schema.String,
	mimeType: Schema.optionalKey(Schema.String),
	sizeBytes: Schema.optionalKey(Schema.Finite),
	url: Schema.optionalKey(Schema.String),
});
export const ArtifactFormatReferences = Schema.Array(ArtifactFormatReference).pipe(Schema.mutable);
export type ArtifactFormatReference = typeof ArtifactFormatReference.Type;

const BuildArtifactReference = Schema.Struct({
	artifactId: Schema.optionalKey(Schema.String),
	diagramId: Schema.optionalKey(Schema.String),
	formats: ArtifactFormatReferences,
	provenance: Schema.optionalKey(Schema.Struct({ sourceArtifactId: Schema.String })),
});

/** The receipt of the named build operations, in the order a host's results list them. */
export function buildReceiptSchema(buildOperations: readonly string[]) {
	return Schema.Struct({
		index: Schema.Number,
		operation: Schema.Literals(buildOperations),
		ok: Schema.Boolean,
		status: Schema.String,
		buildId: Schema.optionalKey(Schema.String),
		requestId: Schema.optionalKey(Schema.String),
		normalizedSpec: Schema.optionalKey(Schema.Unknown),
		quality: Schema.optionalKey(Schema.Unknown),
		artifact: Schema.optionalKey(BuildArtifactReference),
		partial: Schema.optionalKey(BuildArtifactReference),
		edits: Schema.optionalKey(Schema.Unknown),
		issues: Schema.Array(BuildIssue).pipe(Schema.mutable),
	});
}
export type BuildReceipt = ReturnType<typeof buildReceiptSchema>["Type"];

/** What every builder, `editFlowchart` and `createCanvas` resolves to. */
export type BuildResult = {
	readonly status: string;
	readonly buildId?: string | undefined;
	readonly requestId?: string | undefined;
	readonly normalizedSpec?: unknown;
	readonly quality?: unknown;
	readonly edits?: unknown;
	readonly issues: readonly BuildIssue[];
} & (
	| { readonly ok: true; readonly artifact: ArtifactBundle }
	| { readonly ok: false; readonly partial?: PartialArtifactBundle | undefined }
);

function stringValue(value: unknown): string | undefined {
	return typeof value === "string" ? value : undefined;
}
function numberValue(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
export function artifactFormatReferences(value: unknown): ArtifactFormatReference[] {
	if (!Arr.isArray(value)) {
		return [];
	}
	return Arr.flatMap(value, (formatRef) => {
		if (!Predicate.isObject(formatRef)) return [];
		const format = stringValue(formatRef.format);
		if (!format) {
			return [];
		}
		const expiresAt = stringValue(formatRef.expiresAt);
		const mimeType = stringValue(formatRef.mimeType);
		const sizeBytes = numberValue(formatRef.sizeBytes);
		const url = stringValue(formatRef.url);
		return [
			{
				...(expiresAt ? { expiresAt } : {}),
				format,
				...(mimeType ? { mimeType } : {}),
				...(sizeBytes === undefined ? {} : { sizeBytes }),
				...(url ? { url } : {}),
			},
		];
	});
}
// Receipts carry references, not a second copy of the potentially large inline scene/export.
function buildArtifactReference(artifact: ArtifactBundle | PartialArtifactBundle) {
	return {
		...(artifact.artifactId ? { artifactId: artifact.artifactId } : {}),
		...(artifact.diagramId ? { diagramId: artifact.diagramId } : {}),
		formats: artifactFormatReferences(artifact.formats),
		...("provenance" in artifact && artifact.provenance
			? { provenance: { sourceArtifactId: artifact.provenance.sourceArtifactId } }
			: {}),
	};
}
export function buildReceipt(operation: string, index: number, result: BuildResult): BuildReceipt {
	const { ok, status, buildId, requestId, normalizedSpec, issues } = result;
	// Copy before handing the result to script code, which may mutate it.
	return structuredClone({
		index,
		operation,
		ok,
		status,
		...(buildId === undefined ? {} : { buildId }),
		...(requestId === undefined ? {} : { requestId }),
		...(normalizedSpec === undefined ? {} : { normalizedSpec }),
		...(result.quality ? { quality: result.quality } : {}),
		...(result.ok
			? { artifact: buildArtifactReference(result.artifact) }
			: result.partial
				? { partial: buildArtifactReference(result.partial) }
				: {}),
		// An edit's result carries what it applied; the receipt matches it, so execute compacts it.
		...(result.edits ? { edits: result.edits } : {}),
		issues: [...issues],
	});
}
// Match the entire returned value, not just its ID: scripts may edit or extend a build.
// Comparing against the reference-only receipt also preserves explicitly requested inline exports.
export function compactBuildResult(value: unknown, builds: readonly BuildReceipt[]): unknown {
	if (!Predicate.isObject(value) || builds.length === 0) return value;
	const returned = structuredClone(value);
	for (const build of builds) {
		const { index: _index, operation: _operation, ...receipt } = build;
		// Pre-ID failures stay full so readers retain their diagnostics and provenance.
		if (!build.buildId) continue;
		if (!Equal.equals(returned, receipt)) continue;
		const png = Opt.getOrUndefined(
			Arr.findFirst(build.artifact?.formats ?? [], (format) => format.format === "png"),
		)?.url;
		return {
			buildId: build.buildId,
			ok: build.ok,
			...(build.artifact?.artifactId ? { artifactId: build.artifact.artifactId } : {}),
			...(png ? { png } : {}),
		};
	}
	return value;
}
