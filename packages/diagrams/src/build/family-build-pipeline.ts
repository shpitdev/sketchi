import { canvasFailureStatus, canvasValidationIssues } from "./canvas-issues";
import type { ArtifactStorage } from "../artifacts/artifact-storage";
import type { BuildRuntimeEnvironment } from "./host-environment";
import { Effect, Result, Schema } from "effect";
import {
	getCanvasValidationIssues,
	type CanvasSpec,
	type CanvasValidationIssue,
} from "@sketchi/drawing";
import { type ArtifactBuildCapabilities, type BuildDelivery } from "./artifact-delivery";
import { type BuildIssue } from "./build-issue";
import { type QualityReport } from "./quality-report";
import { type familyBuildContracts } from "./family-build-contracts";

export interface BuildRejection<A> {
	readonly status: string;
	readonly toResult: () => A;
}
/** @public */
export interface BuildFailure<Reason, Context, Response> extends BuildRejection<Response> {
	readonly _tag: "BuildFailure";
	readonly reason: Reason;
	readonly context: Context;
}
export function buildResponse<A, E extends BuildRejection<unknown>, R>(
	effect: Effect.Effect<A, E, R>,
): Effect.Effect<A | (E extends BuildRejection<infer B> ? B : never), never, R>;
export function buildResponse<A, B, R>(effect: Effect.Effect<A, BuildRejection<B>, R>) {
	return effect.pipe(Effect.catch((error) => Effect.succeed(error.toResult())));
}

export interface DrawableDiagram<N, C, E, I> {
	readonly normalizedSpec: N;
	readonly checked: Result.Result<C, E>;
	readonly issues: I[];
	readonly embedIcons: (scene: CanvasSpec) => Effect.Effect<{
		readonly scene: CanvasSpec;
		readonly issues: I[];
	}>;
	readonly storedSpec: Effect.Effect<unknown>;
}

export interface FamilyBuildSteps<D, N, C, E, S extends string, I, R> {
	readonly prepare: (input: unknown) => Result.Result<unknown, E>;
	readonly toDiagram: (
		authored: D,
		document: Schema.Codec<D, unknown>,
	) => Effect.Effect<DrawableDiagram<N, C, E, I>, E, R>;
	readonly assess: (diagram: C, threshold: number) => QualityReport;
	readonly render: (diagram: C) => Result.Result<CanvasSpec, E>;
	readonly assessScene: (diagram: C, scene: CanvasSpec, quality: QualityReport) => QualityReport;
	readonly warnings: (
		diagram: C,
		request: string | undefined,
		scene: CanvasSpec,
		authored: D,
	) => I[];
	readonly inputIssues: (error: Schema.SchemaError) => BuildIssue[];
	readonly documentStatus: (error: E) => S | "limit_exceeded";
	readonly documentIssues: (error: E) => BuildIssue[];
	readonly qualityIssues: (quality: QualityReport) => BuildIssue[];
	readonly renderHint: string;
}

type Contracts<
	D,
	N,
	E,
	S extends string,
	T extends Schema.Top,
	P extends Schema.Codec<BuildIssue>,
	Name extends string,
> = ReturnType<typeof familyBuildContracts<D, N, E, S, T, P, Name>>;

/** @public */
export interface BuildPipelineSchemas {
	readonly request: Schema.Top;
	readonly accepted: Schema.Top;
	readonly rejected: Schema.Top;
	readonly reason: Schema.Top;
	readonly context: Schema.Top;
}

/** @public */
export type FamilyBuildFailure<C extends BuildPipelineSchemas> = BuildFailure<
	C["reason"]["Type"],
	C["context"]["Type"],
	C["rejected"]["Type"]
>;

export interface FamilyBuildPipeline<C extends BuildPipelineSchemas, E, R> {
	contracts: C;
	prepare: (input: unknown) => Result.Result<unknown, E>;
	decode: (input: unknown) => Effect.Effect<C["request"]["Type"], FamilyBuildFailure<C>>;
	run: (
		input: unknown,
		capabilities: ArtifactBuildCapabilities<BuildRuntimeEnvironment | ArtifactStorage>,
		delivery?: Pick<BuildDelivery, "provenance">,
	) => Effect.Effect<
		C["accepted"]["Type"],
		FamilyBuildFailure<C>,
		BuildRuntimeEnvironment | ArtifactStorage | R
	>;
}

export function familyBuildPipeline<
	D,
	N,
	C,
	E,
	const S extends string,
	T extends Schema.Top,
	P extends Schema.Codec<BuildIssue>,
	const Name extends string,
	R,
>(
	contracts: Contracts<D, N, E, S, T, P, Name>,
	steps: FamilyBuildSteps<D, N, C, E, S, P["Type"], R>,
): FamilyBuildPipeline<Contracts<D, N, E, S, T, P, Name>, E, R> {
	type Request = typeof contracts.request.Type;
	type Accepted = typeof contracts.accepted.Type;
	type Rejected = typeof contracts.rejected.Type;
	type Reason = typeof contracts.reason.Type;
	type Context = typeof contracts.context.Type;
	type Failure = BuildFailure<Reason, Context, Rejected>;

	class FamilyBuildFailure extends Schema.TaggedError<
		FamilyBuildFailure,
		{ readonly brand: unique symbol }
	>()("BuildFailure", { reason: contracts.reason, context: contracts.context }) {
		get status() {
			return rejectionStatus(this.reason, steps.documentStatus);
		}
		toResult(): Rejected {
			return {
				ok: false,
				status: this.status,
				...this.context,
				issues: rejectionIssues(this.reason, contracts.name, steps),
			};
		}
	}
	const reject = (reason: Reason, context: Context) =>
		// Failure context contains the document that failed; validating its constraints again would turn a typed rejection into a defect.
		new FamilyBuildFailure({ reason, context }, { disableChecks: true });

	const decode: (input: unknown) => Effect.Effect<Request, Failure> = Effect.fn(
		`${contracts.name}.decodeRequest`,
	)(function* (input: unknown) {
		const prepared = yield* Effect.fromResult(steps.prepare(input)).pipe(
			Effect.mapError((error) => reject({ _tag: "Document", error }, {})),
		);
		return yield* Schema.decodeUnknownEffect(contracts.request, {
			errors: "all",
			reportInput: true,
		})(prepared).pipe(Effect.mapError((error) => reject({ _tag: "Input", error }, {})));
	});

	const build: <CR>(
		request: Request,
		capabilities: ArtifactBuildCapabilities<CR>,
		delivery?: Pick<BuildDelivery, "provenance">,
	) => Effect.Effect<Accepted, Failure, R | CR> = Effect.fn(`${contracts.name}.build`)(function* <
		CR,
	>(
		request: Request,
		capabilities: ArtifactBuildCapabilities<CR>,
		delivery?: Pick<BuildDelivery, "provenance">,
	) {
		const identity = yield* newBuildIdentity(capabilities, request.requestId);
		const drawable = yield* steps
			.toDiagram(request.spec, contracts.document)
			.pipe(Effect.mapError((error) => reject({ _tag: "Document", error }, identity)));
		const context = { ...identity, normalizedSpec: drawable.normalizedSpec };
		const diagram = yield* Effect.fromResult(drawable.checked).pipe(
			Effect.mapError((error) => reject({ _tag: "Document", error }, context)),
		);
		const quality = steps.assess(diagram, qualityThreshold(request));
		const assessed = { ...context, quality };
		if (!quality.accepted) return yield* reject({ _tag: "Quality", quality }, assessed);
		const rendered = yield* Effect.try({
			try: () => steps.render(diagram),
			catch: (cause) => reject({ _tag: "Render", cause }, assessed),
		}).pipe(Effect.withSpan(`${contracts.name}.render`));
		const drawn = yield* Effect.fromResult(rendered).pipe(
			Effect.mapError((error) => reject({ _tag: "Document", error }, assessed)),
		);
		const embedded = yield* drawable.embedIcons(drawn);
		const sceneIssues = getCanvasValidationIssues(embedded.scene);
		if (sceneIssues.length > 0)
			return yield* reject({ _tag: "Scene", issues: sceneIssues }, assessed);
		const finalQuality = steps.assessScene(diagram, embedded.scene, quality);
		const finalContext = { ...context, quality: finalQuality };
		if (!finalQuality.accepted)
			return yield* reject({ _tag: "Quality", quality: finalQuality }, finalContext);
		const document = { type: contracts.name, spec: yield* drawable.storedSpec };
		const exported = yield* capabilities
			.exportScene(embedded.scene, { ...request, ...delivery, document })
			.pipe(
				Effect.mapError((error) =>
					reject(
						{ _tag: "Delivery", status: error.status, issues: error.issues },
						{ ...finalContext, partial: error.partial ?? { diagramId: embedded.scene.diagramId } },
					),
				),
			);
		return {
			ok: true,
			status: "accepted",
			...context,
			quality: finalQuality,
			artifact: exported.artifact,
			issues: [
				...drawable.issues,
				...embedded.issues,
				...steps.warnings(diagram, requestText(request), embedded.scene, request.spec),
				...exported.issues,
			],
		} satisfies Accepted;
	});

	return {
		contracts,
		prepare: steps.prepare,
		decode,
		run: (
			input: unknown,
			capabilities: ArtifactBuildCapabilities<BuildRuntimeEnvironment | ArtifactStorage>,
			delivery?: Pick<BuildDelivery, "provenance">,
		) => Effect.flatMap(decode(input), (request) => build(request, capabilities, delivery)),
	};
}

function newBuildIdentity<CR>(
	capabilities: ArtifactBuildCapabilities<CR>,
	requestId: string | undefined,
) {
	return Effect.map(
		Effect.sync(() => capabilities.createId("build")),
		(buildId) => ({
			buildId,
			...(requestId ? { requestId } : {}),
		}),
	);
}

function qualityThreshold(request: {
	readonly options?: { readonly minQualityScore?: number };
}): number {
	return request.options?.minQualityScore ?? 8;
}

function requestText(request: object): string | undefined {
	return "request" in request && typeof request.request === "string" ? request.request : undefined;
}

type RejectionReason<E> =
	| { readonly _tag: "Input"; readonly error: Schema.SchemaError }
	| { readonly _tag: "Document"; readonly error: E }
	| { readonly _tag: "Quality"; readonly quality: QualityReport }
	| { readonly _tag: "Render"; readonly cause: unknown }
	| {
			readonly _tag: "Scene";
			readonly issues: readonly CanvasValidationIssue[];
	  }
	| {
			readonly _tag: "Delivery";
			readonly status: "limit_exceeded" | "export_failed" | "storage_failed";
			readonly issues: readonly BuildIssue[];
	  };

function rejectionStatus<E, S extends string>(
	reason: RejectionReason<E>,
	documentStatus: (error: E) => S | "limit_exceeded",
) {
	switch (reason._tag) {
		case "Input":
			return "invalid_input" as const;
		case "Document":
			return documentStatus(reason.error);
		case "Quality":
			return "quality_failed" as const;
		case "Render":
			return "render_failed" as const;
		case "Scene":
			return canvasFailureStatus(reason.issues);
		case "Delivery":
			return reason.status;
	}
}

function rejectionIssues<E>(
	reason: RejectionReason<E>,
	name: string,
	steps: Pick<
		FamilyBuildSteps<never, never, never, E, string, never, never>,
		"inputIssues" | "documentIssues" | "qualityIssues" | "renderHint"
	>,
): BuildIssue[] {
	switch (reason._tag) {
		case "Input":
			return steps.inputIssues(reason.error);
		case "Document":
			return steps.documentIssues(reason.error);
		case "Quality":
			return steps.qualityIssues(reason.quality);
		case "Render":
			return [
				{
					code: "render_failed",
					severity: "error",
					stage: "render",
					message:
						reason.cause instanceof Error
							? reason.cause.message
							: `Unable to render ${name} scene.`,
					hint: steps.renderHint,
				},
			];
		case "Scene":
			return canvasValidationIssues(reason.issues, () => steps.renderHint);
		case "Delivery":
			return [...reason.issues];
	}
}
