import { Array, Effect, Predicate, Result, Schema, SchemaIssue } from "effect";
import { type CanvasSpec } from "@sketchi/drawing";
import { type BuildIssue, type BuildIssueCode } from "./build-issue";
import { type DiagramCounts, type QualityReport } from "./quality-report";
import { type DrawableDiagram } from "./family-build-pipeline";

export function toolSchemaWithoutStyle<
	const F extends Schema.Struct.Fields & { readonly style: Schema.Top },
>(document: Schema.Struct<F>) {
	return document.mapFields(({ style: _style, ...fields }) => fields);
}

export function keepRequest(input: unknown): Result.Result<unknown, never> {
	return Result.succeed(input);
}

export function expandSpecShorthand(shorthand: (spec: unknown) => unknown) {
	return (input: unknown): Result.Result<unknown, never> =>
		Result.succeed(
			Predicate.isObject(input) && "spec" in input
				? { ...input, spec: shorthand(input["spec"]) }
				: input,
		);
}

export function normalizeThenCheck<D, N, C, E>(
	normalize: (authored: D) => N,
	check: (diagram: N) => Result.Result<C, E>,
) {
	return (
		authored: D,
		document: Schema.Codec<D, unknown>,
	): Effect.Effect<DrawableDiagram<N, C, E, never>> =>
		Effect.sync(() => {
			const normalizedSpec = normalize(authored);
			return {
				normalizedSpec,
				checked: check(normalizedSpec),
				issues: [],
				embedIcons: drawsNoIcons,
				storedSpec: encodedAuthoredSpec(document, authored),
			};
		});
}

function drawsNoIcons(scene: CanvasSpec) {
	return Effect.succeed({ scene, issues: [] });
}

export function encodedAuthoredSpec<D>(document: Schema.Codec<D, unknown>, authored: D) {
	return Effect.suspend(() => Schema.encodeEffect(document)(authored)).pipe(Effect.orDie);
}

export function fullMarks<C>(counts: (diagram: C) => DiagramCounts) {
	return (diagram: C, threshold: number): QualityReport => {
		const { nodeCount, edgeCount } = counts(diagram);
		return {
			accepted: 10 >= threshold,
			score: 10,
			threshold,
			summary: { nodeCount, edgeCount },
			checks: [],
		};
	};
}

export function alwaysRenders<C>(render: (diagram: C) => CanvasSpec) {
	return (diagram: C): Result.Result<CanvasSpec, never> => Result.succeed(render(diagram));
}

export function keepQuality(_diagram: unknown, _scene: CanvasSpec, quality: QualityReport) {
	return quality;
}

export function noWarnings(): never[] {
	return [];
}

export function always<const S extends string>(status: S) {
	return (): S => status;
}

export function specPathIssues(error: {
	readonly issues: readonly {
		readonly code: string;
		readonly path: string;
		readonly message: string;
		readonly hint: string;
	}[];
}): BuildIssue[] {
	return Array.map(error.issues, (entry) => ({
		code: entry.code,
		severity: "error",
		stage: "input",
		ref: { kind: "request", path: `spec.${entry.path}` },
		message: entry.message,
		hint: entry.hint,
	}));
}

export function requestSchemaIssues(family: string) {
	return (error: Schema.SchemaError): BuildIssue[] =>
		Array.map(
			Array.take(SchemaIssue.makeFormatterStandardSchemaV1()(error.issue).issues, 20),
			(entry) => ({
				code: "invalid_type",
				severity: "error",
				stage: "input",
				ref: {
					kind: "request",
					path:
						Array.join(
							Array.map(entry.path ?? [], (part) =>
								String(typeof part === "object" ? part.key : part),
							),
							".",
						) || "input",
				},
				message: entry.message,
				hint: `Repair the request using the ${family} document schema.`,
			}),
		);
}

export const belowQualityThreshold = {
	code: "quality_below_threshold",
	hint: "Revise the document to meet the requested quality threshold.",
} as const;

export function qualityChecksAsIssues(issue: {
	readonly code: BuildIssueCode;
	readonly hint: string;
}) {
	return (quality: QualityReport): BuildIssue[] =>
		Array.map(quality.checks, (check) => ({
			code: issue.code,
			severity: check.severity,
			stage: "quality",
			message: check.message,
			hint: issue.hint,
			...(check.refs[0] ? { ref: check.refs[0] } : {}),
		}));
}
