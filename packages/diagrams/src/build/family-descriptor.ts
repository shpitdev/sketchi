import { Effect, Predicate, Result, Schema } from "effect";
import type { CanvasSpec } from "@sketchi/drawing";
import type { CanvasInput } from "../canvas/canvas-input";
import type { BuildIconSource } from "../icons/node-logos";
import type { CoverageIssue } from "../families/request-coverage";
import type { BuildIssue } from "./build-issue";
import type { FamilyInvalidStatus } from "./family-build-contracts";
import type { familyBuildPipeline } from "./family-build-pipeline";
import type { DiagramCounts } from "./quality-report";
import { type NamedPart, writtenField, writtenName, type WrittenSpec } from "./written-parts";

type CanvasNodeInput = Extract<CanvasInput["elements"][number], { readonly type: "node" }>;
type CanvasRoles = Readonly<Record<string, (scene: CanvasInput, node: CanvasNodeInput) => boolean>>;
const NO_CANVAS_ROLES: CanvasRoles = {};

export function canonical<
	S extends Schema.Top & { readonly Type: { readonly type: string } },
	E,
	RE,
>(
	schema: S,
	type: S["Type"]["type"],
	validate: (diagram: S["Type"]) => Result.Result<S["Type"], E>,
	render: (diagram: S["Type"]) => Result.Result<CanvasSpec, RE>,
	counts: (diagram: S["Type"]) => DiagramCounts,
): {
	readonly schema: S;
	readonly counts: (diagram: { readonly type: string }) => DiagramCounts;
	readonly validate: (diagram: { readonly type: string }) => Result.Result<S["Type"], E>;
	readonly render: (diagram: { readonly type: string }) => Result.Result<CanvasSpec, RE>;
} {
	// Only the tag is needed here: callers already carry the canonical schema's union.
	const matches = (diagram: { readonly type: string }): diagram is S["Type"] =>
		diagram.type === type;
	return {
		schema,
		counts: (diagram) => {
			if (!matches(diagram)) throw new Error("Mismatched canonical family");
			return counts(diagram);
		},
		validate: (diagram: { readonly type: string }): Result.Result<S["Type"], E> => {
			if (!matches(diagram)) throw new Error("Mismatched canonical family");
			return validate(diagram);
		},
		render: (diagram: { readonly type: string }): Result.Result<CanvasSpec, RE> => {
			if (!matches(diagram)) throw new Error("Mismatched canonical family");
			return render(diagram);
		},
	};
}

export interface FamilyCoverage {
	readonly check: (request: string, diagram: { readonly type: string }) => readonly CoverageIssue[];
	readonly keeps: (
		request: string,
		original: { readonly type: string },
		repaired: { readonly type: string },
	) => boolean;
}

export function coverage<N extends { readonly type: string }>(
	type: N["type"],
	owner: {
		readonly check: (request: string, diagram: N) => readonly CoverageIssue[];
		readonly keeps: (request: string, original: N, repaired: N) => boolean;
	},
): FamilyCoverage {
	const matches = (diagram: { readonly type: string }): diagram is N => diagram.type === type;
	return {
		check: (request, diagram) => {
			if (!matches(diagram)) throw new Error("Mismatched canonical family");
			return owner.check(request, diagram);
		},
		keeps: (request, original, repaired) =>
			matches(original) && matches(repaired) && owner.keeps(request, original, repaired),
	};
}

export function documentFrom<N extends { readonly type: string }, Spec>(
	type: string,
	spec: (diagram: N) => Spec,
) {
	const matches = (diagram: { readonly type: string }): diagram is N => diagram.type === type;
	return (diagram: {
		readonly type: string;
	}): { readonly type: N["type"]; readonly spec: Spec } => {
		if (!matches(diagram)) throw new Error("Mismatched canonical family");
		return { type: diagram.type, spec: spec(diagram) };
	};
}

export const withoutTag = <N extends { readonly type: string }>({
	type: _type,
	...spec
}: N): Omit<N, "type"> => spec;

export function canonicalFamily<N extends { readonly type: string }, D, E>(owner: {
	readonly type: N["type"];
	readonly diagram: Schema.Codec<N, unknown>;
	readonly validate: (diagram: N) => Result.Result<unknown, E>;
	readonly render: (diagram: N) => Result.Result<CanvasSpec, E>;
	readonly counts: (diagram: N) => DiagramCounts;
	readonly validationError: Schema.Codec<E, unknown>;
	readonly toSpec: (diagram: N) => D;
}) {
	return {
		type: owner.type,
		canonical: canonical(
			owner.diagram,
			owner.type,
			(diagram) => Result.map(owner.validate(diagram), () => diagram),
			owner.render,
			owner.counts,
		),
		validationError: owner.validationError,
		toDocument: documentFrom(owner.type, owner.toSpec),
	};
}

export function family<
	const O extends string,
	D,
	N,
	C,
	E,
	const S extends FamilyInvalidStatus,
	T extends Schema.Top & { readonly DecodingServices: never },
	P extends Schema.Codec<BuildIssue>,
	const Name extends string,
	R extends BuildIconSource,
	const F extends {
		readonly operation: O;
		readonly path: string;
		readonly type: string;
		readonly canonical: {
			readonly schema: Schema.Top;
			readonly counts: (diagram: { readonly type: string }) => DiagramCounts;
		};
		readonly validationError: Schema.Top;
		readonly docs: {
			readonly choice: { readonly label: string };
			readonly noun: string;
			readonly toolName: string;
		};
		readonly canvasRoles?: CanvasRoles;
		readonly coverage?: FamilyCoverage;
	},
>(
	definition: F & {
		readonly build: ReturnType<typeof familyBuildPipeline<D, N, C, E, S, T, P, Name, R>>;
		readonly writtenParts: (spec: WrittenSpec) => readonly unknown[];
	},
) {
	const build = definition.build;
	const contracts = build.contracts;
	const type: F["type"] = definition.type;
	const document = Schema.Struct({ type: Schema.Literal(type), spec: contracts.document });
	const familyCoverage: FamilyCoverage | undefined = definition.coverage;
	return {
		...definition,
		label: definition.docs.choice.label,
		type,
		spec: contracts.document,
		request: contracts.request,
		contracts: {
			input: contracts.input,
			output: contracts.result,
			accepted: contracts.accepted,
			rejected: contracts.rejected,
		},
		canvasRoles: definition.canvasRoles ?? NO_CANVAS_ROLES,
		coverage: familyCoverage,
		studioInput: contracts.toolInput,
		toolPart: `tool-${definition.docs.toolName}` as const,
		/** The named parts in a call's input, also while the model is still writing it. */
		namedParts: (input: unknown): readonly NamedPart[] => {
			const spec = writtenField(input, "spec");
			if (!Predicate.isObject(spec)) return [];
			return definition.writtenParts(spec).flatMap((part) => {
				const name = writtenName(part);
				return name === undefined ? [] : [{ name, part }];
			});
		},
		counts: definition.canonical.counts,
		prepare: build.prepare,
		decode: build.decode,
		document,
		decodeDocument: (input: unknown) =>
			Effect.fromResult(build.prepare({ spec: input })).pipe(
				Effect.flatMap((prepared) =>
					Schema.decodeUnknownEffect(contracts.document, { errors: "all" })(
						typeof prepared === "object" && prepared !== null && "spec" in prepared
							? prepared.spec
							: undefined,
					),
				),
				Effect.map((spec) => ({ type, spec })),
			),
	};
}
