import {
	Array as Arr,
	Option as Opt,
	Record as Rec,
	Result,
	Clock,
	Effect,
	FiberSet,
	Schema,
	String as Str,
	Predicate,
} from "effect";
import "@tanstack/react-start/server-only";
import { BuildRuntimeEnvironment } from "@sketchi/diagrams/build";
import {
	ArtifactFormatReferences,
	artifactFormatReferences,
	type BuildReceipt,
	buildReceiptSchema,
	type RunnableCodeModeOperation,
	codeModeOperationMap,
	compactBuildResult,
	type PatchResult,
} from "@sketchi/diagrams/code-mode";
import { normalizeCode } from "@cloudflare/codemode";
import { CodeModeSandbox, CodeModeExecutionError, type SandboxFunctions } from "./sandbox.server";
import { withTelemetryCorrelation } from "@sketchi/observability";
import { StudioRequestMetadata } from "../../server/context.server";
import { PNG_EXPORT_TIMEOUT_MS } from "../render/browser-render-pool.server";
import { SKETCHI_EXECUTE_CODE_DESCRIPTION } from "./mcp-docs.server";
import { studioOperations, type StudioOperationServices } from "./studio-operations.server";
import { StudioCodeModeUsage } from "../build/usage-events.server";
/**
 * A script's default PNGs share this budget, so execute stays responsive; an explicit
 * "png" in artifactFormats waits for the renderer's own PNG_EXPORT_TIMEOUT_MS instead.
 */
const DEFAULT_PNG_BUDGET_MS = 15000;
const DEFAULT_PNG_UNAVAILABLE_HINT = `Scene and Excalidraw are available. For the PNG, call again with options.artifactFormats ["scene", "excalidraw", "png"], which gives the export ${PNG_EXPORT_TIMEOUT_MS / 1000} seconds.`;
const ExecuteRequestContract = Schema.Struct({
	code: Schema.NonEmptyString.annotate({ description: SKETCHI_EXECUTE_CODE_DESCRIPTION }),
});
export const ExecuteRequestSchema = ExecuteRequestContract;
const ExecuteArtifactDeliveryContract = Schema.Struct({
	artifactId: Schema.String,
	diagramId: Schema.optionalKey(Schema.String),
	excalidrawUrl: Schema.optionalKey(Schema.String),
	finalResponseInstruction: Schema.String,
	finalResponseText: Schema.String,
	formats: ArtifactFormatReferences,
	pngUrl: Schema.optionalKey(Schema.String),
	sceneUrl: Schema.optionalKey(Schema.String),
});
const BUILD_OPERATIONS = Arr.map(
	Arr.filter(studioOperations, (operation) => operation.kind === "build"),
	(operation) => operation.name,
);
function coverageNotice(
	delivery: ArtifactDelivery | undefined,
	builds: readonly (BuildReceipt | undefined)[],
): string | undefined {
	const delivered = Opt.getOrUndefined(
		Arr.findFirst(
			builds,
			(build) =>
				build?.operation === "buildFlowchart" &&
				build.ok &&
				delivery !== undefined &&
				build.artifact?.artifactId === delivery.artifactId,
		),
	);
	const missing = Arr.filter(delivered?.issues ?? [], (issue) => issue.stage === "coverage");
	if (!delivery || missing.length === 0) return undefined;
	return Arr.join(
		[
			`Before you answer, fix what the request states that this flowchart misses with sketchi.editFlowchart({ artifactId: "${delivery.artifactId}", edits }), then answer with that result:`,
			...Arr.map(missing, (issue) => `- ${issue.message}`),
		],
		"\n",
	);
}
const COVERAGE_DELIVERY_INSTRUCTION =
	"Fix the coverage issues with editFlowchart first, then paste that result's artifactDelivery.finalResponseText as the final chat response and stop.";
/** Encoding follows this field order; clients cut long results, so what to act on precedes the bulk. */
const ExecuteResultContract = Schema.Struct({
	ok: Schema.Boolean,
	error: Schema.optionalKey(Schema.String),
	coverageNotice: Schema.optionalKey(Schema.String),
	finalResponseText: Schema.optionalKey(Schema.String),
	artifactDelivery: Schema.optionalKey(ExecuteArtifactDeliveryContract),
	result: Schema.optionalKey(Schema.Unknown),
	logs: Schema.optionalKey(Schema.Array(Schema.String).pipe(Schema.mutable)),
	builds: Schema.Array(buildReceiptSchema(BUILD_OPERATIONS)).pipe(Schema.mutable),
});
export const ExecuteResultSchema = ExecuteResultContract;
type ArtifactDelivery = typeof ExecuteArtifactDeliveryContract.Type;
type ArtifactDeliveryFormat = ArtifactDelivery["formats"][number];
type SketchiCodeModeExecuteOutput = typeof ExecuteResultContract.Type & Record<string, unknown>;
/**
 * Wait in the sandbox too: an unawaited RPC may not have reached the host yet. The return value
 * leaves as JSON text, so a value JSON cannot carry fails here, where the script can be told which.
 */
function sandboxProgram(code: string, operationNames: string): string {
	return `async () => {
      const messageOf = (cause) => {
        const message = typeof cause === "string" ? cause : cause?.message;
        return typeof message === "string" && message ? message : undefined;
      };
      const pendingBuilds = [];
      const trackedSketchi = new Proxy(sketchi, {
        get(target, name) {
          const method = target[name];
          if (!${operationNames}.includes(name)) return method;
          return (...args) => {
            const pending = method(...args);
            pendingBuilds.push(pending);
            return pending;
          };
        }
      });
      let returned;
      try {
        returned = await ((sketchi) => {
          const script = ${code};
          return script();
        })(trackedSketchi);
      } catch (cause) {
        throw new Error(messageOf(cause) ?? "The script threw a value without an error message.");
      } finally {
        for (let index = 0; index < pendingBuilds.length;) {
          const batch = pendingBuilds.slice(index);
          index = pendingBuilds.length;
          await Promise.allSettled(batch);
        }
      }
      const jsonKinds = ["Object", "Array", "String", "Number", "Boolean", "Null", "Undefined"];
      try {
        return JSON.stringify(returned, (key, value) => {
          if (value instanceof Error) return { name: value.name, message: value.message };
          const kind = Object.prototype.toString.call(value).slice(8, -1);
          if (jsonKinds.includes(kind)) return value;
          throw new Error("it holds a value of type " + kind + (key ? ' at "' + key + '"' : ""));
        });
      } catch (cause) {
        throw new Error("The script ran, but its return value is not JSON: " + (messageOf(cause) ?? "a getter or toJSON threw a value without an error message") + ". Await promises and return plain objects, arrays, strings, numbers, booleans or null." + (pendingBuilds.length ? " builds lists what was already built; do not build it again." : ""));
      }
    }`;
}
function stringValue(value: unknown): string | undefined {
	return typeof value === "string" ? value : undefined;
}
function acceptedArtifactResultFrom(value: unknown): Record<string, unknown> | undefined {
	if (!Predicate.isObject(value)) {
		return undefined;
	}
	if (value.ok === true && Predicate.isObject(value.artifact)) {
		return value;
	}
	if (value.ok === true && stringValue(value.artifactId) && Arr.isArray(value.formats)) {
		return value;
	}
	return (
		acceptedArtifactResultFrom(value.result) ??
		acceptedArtifactResultFrom(value.patched) ??
		acceptedArtifactResultFrom(value.built) ??
		acceptedArtifactResultFrom(value.artifact)
	);
}
function urlForFormat(
	formats: readonly ArtifactDeliveryFormat[],
	format: string,
): string | undefined {
	return Opt.getOrUndefined(Arr.findFirst(formats, (formatRef) => formatRef.format === format))
		?.url;
}
function fallbackArtifactUrl(
	origin: string,
	input: {
		artifactId: string;
		format: string;
	},
): string {
	const url = new URL(`/api/v1/artifacts/${encodeURIComponent(input.artifactId)}`, origin);
	url.searchParams.set("format", input.format);
	url.searchParams.set("raw", "true");
	return url.toString();
}
function returnedPngFailureText(value: unknown): string | undefined {
	if (!Predicate.isObject(value)) return undefined;
	if (value.ok === false && value.status === "export_failed" && Arr.isArray(value.issues)) {
		const failure = Opt.getOrUndefined(
			Arr.findFirst(
				value.issues,
				(issue) =>
					Predicate.isObject(issue) && issue.code === "render_failed" && issue.stage === "export",
			),
		);
		if (Predicate.isObject(failure))
			return `PNG unavailable: ${stringValue(failure.message) ?? "Rendering failed."} ${stringValue(failure.hint) ?? "Retry the request."}`;
	}
	return (
		returnedPngFailureText(value.result) ??
		returnedPngFailureText(value.patched) ??
		returnedPngFailureText(value.built)
	);
}
function artifactDeliveryResponseText(input: {
	artifactId: string;
	diagramId?: string;
	excalidrawUrl?: string;
	formats: readonly ArtifactDeliveryFormat[];
	pngUrl?: string;
}): string {
	return Arr.join(
		[
			"Sketchi artifact ready.",
			`Artifact ID: ${input.artifactId}`,
			...(input.diagramId ? [`Diagram ID: ${input.diagramId}`] : []),
			`Formats: ${Arr.join(
				Arr.map(input.formats, (formatRef) => formatRef.format),
				", ",
			)}`,
			...(input.excalidrawUrl ? [`Excalidraw URL: ${input.excalidrawUrl}`] : []),
			...(input.pngUrl ? [`PNG URL: ${input.pngUrl}`] : []),
		],
		"\n",
	);
}
function artifactDeliveryFrom(
	value: unknown,
	options: {
		origin?: string;
	} = {},
): ArtifactDelivery | undefined {
	const accepted = acceptedArtifactResultFrom(value);
	const artifact = Predicate.isObject(accepted?.artifact) ? accepted.artifact : accepted;
	const artifactId = stringValue(artifact?.artifactId);
	if (!artifact || !artifactId) {
		return undefined;
	}
	const formats = artifactFormatReferences(artifact.formats);
	if (formats.length === 0) {
		return undefined;
	}
	const formatsWithUrls = Arr.map(formats, (formatRef) => ({
		...formatRef,
		...(formatRef.url || !options.origin
			? {}
			: {
					url: fallbackArtifactUrl(options.origin, {
						artifactId,
						format: formatRef.format,
					}),
				}),
	}));
	const diagramId = stringValue(artifact.diagramId);
	const excalidrawUrl = urlForFormat(formatsWithUrls, "excalidraw");
	const pngUrl = urlForFormat(formatsWithUrls, "png");
	const sceneUrl = urlForFormat(formatsWithUrls, "scene");
	const finalResponseText = artifactDeliveryResponseText({
		artifactId,
		...(diagramId ? { diagramId } : {}),
		...(excalidrawUrl ? { excalidrawUrl } : {}),
		formats: formatsWithUrls,
		...(pngUrl ? { pngUrl } : {}),
	});
	return {
		artifactId,
		...(diagramId ? { diagramId } : {}),
		...(excalidrawUrl ? { excalidrawUrl } : {}),
		finalResponseInstruction:
			"Paste artifactDelivery.finalResponseText as the final chat response and stop. Do not inspect nested inline JSON, call write_to_file/Create, create a Markdown wrapper, create a Mermaid diagram, create a local file, or create a separate Antigravity artifact after Sketchi accepts the diagram.",
		finalResponseText,
		formats: formatsWithUrls,
		...(pngUrl ? { pngUrl } : {}),
		...(sceneUrl ? { sceneUrl } : {}),
	};
}
const decodeSandboxResult = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));
const ExecuteResultJson = Schema.fromJsonString(ExecuteResultContract);
/**
 * Text cut by length can end in half an emoji, and a strict JSON client rejects the whole message for
 * its lone \ud83c escape. Escaped backslashes go first, so text that spells out an escape survives.
 * A result with no JSON form passes unchanged, for the MCP server to refuse.
 */
const withWholeCharacters = (output: SketchiCodeModeExecuteOutput) =>
	Schema.encodeEffect(ExecuteResultJson)(output).pipe(
		Effect.map(Str.replaceAll("\\\\", "\\u005c")),
		Effect.map(Str.replaceAll(/\\ud[89a-f][0-9a-f]{2}/g, "\ufffd")),
		Effect.flatMap(Schema.decodeEffect(ExecuteResultJson)),
		Effect.orElseSucceed(() => output),
	);
export const executeSketchiCodeMode = Effect.fn("studio.mcp.execute")(function* (
	input: typeof ExecuteRequestSchema.Type,
) {
	const metadata = yield* StudioRequestMetadata;
	const usage = yield* StudioCodeModeUsage;
	const sandbox = yield* CodeModeSandbox;
	const usageContext = yield* usage.createContext;
	const startedAt = yield* Clock.currentTimeMillis;
	const deadline = (yield* Clock.currentTimeMillis) + DEFAULT_PNG_BUDGET_MS;
	const sketchi = yield* codeModeOperationMap(
		Arr.map(studioOperations, (operation) => withStudioDelivery(operation, deadline)),
	);
	const executed = yield* Effect.scoped(
		Effect.gen(function* () {
			const fibers = yield* FiberSet.make();
			// Not in a traced helper: `runtimePromise` captures the current span, and the sandbox's
			// builds belong under `studio.mcp.execute`.
			const run = yield* FiberSet.runtimePromise(fibers)<StudioOperationServices>();
			const functions: SandboxFunctions = Rec.filterMap(sketchi.calls, (call) =>
				call === undefined ? Result.failVoid : Result.succeed((input: unknown) => run(call(input))),
			);
			const operationNames = yield* Schema.encodeEffect(
				Schema.fromJsonString(Schema.Array(Schema.String)),
			)(BUILD_OPERATIONS).pipe(Effect.orDie);
			const code = yield* Effect.try({
				try: () => sandboxProgram(normalizeCode(input.code), operationNames),
				catch: (cause) =>
					new CodeModeExecutionError({
						cause,
						message: cause instanceof Error ? cause.message : "Invalid script.",
						stage: "execute",
					}),
			});
			const execution = yield* sandbox.execute(code, functions);
			// The sandbox drains its RPC calls too: awaitEmpty alone cannot see an RPC that
			// has not reached this host. Error/timeout/cancellation closes this scope instead.
			if (!execution.error) yield* FiberSet.awaitEmpty(fibers);
			const receipts = yield* sketchi.builds;
			const result =
				execution.result === undefined
					? undefined
					: yield* decodeSandboxResult(execution.result).pipe(
							Effect.mapError(
								(cause) =>
									new CodeModeExecutionError({
										cause,
										message: "The script's return value did not arrive as JSON.",
										stage: "execute",
									}),
							),
						);
			const delivery = artifactDeliveryFrom(result, { origin: metadata.origin });
			const selected = Opt.getOrUndefined(
				Arr.findFirst(
					receipts,
					(build) => build.ok && build.artifact?.artifactId === delivery?.artifactId,
				),
			);
			const selectedIssues = selected?.issues ?? acceptedArtifactResultFrom(result)?.issues;
			const pngNote = delivery
				? Arr.isArray(selectedIssues) &&
					Arr.some(
						selectedIssues,
						(issue) => Predicate.isObject(issue) && issue.code === "png_unavailable",
					)
					? `PNG unavailable. ${DEFAULT_PNG_UNAVAILABLE_HINT}`
					: undefined
				: returnedPngFailureText(result);
			const artifactDelivery =
				delivery && pngNote
					? { ...delivery, finalResponseText: `${delivery.finalResponseText}\n${pngNote}` }
					: delivery;
			const finalResponseText = artifactDelivery?.finalResponseText ?? pngNote;
			const notice = !execution.error ? coverageNotice(artifactDelivery, receipts) : undefined;
			return {
				...(artifactDelivery
					? {
							artifactDelivery: notice
								? { ...artifactDelivery, finalResponseInstruction: COVERAGE_DELIVERY_INSTRUCTION }
								: artifactDelivery,
						}
					: {}),
				...(notice ? { coverageNotice: notice } : finalResponseText ? { finalResponseText } : {}),
				ok: !execution.error,
				...(execution.error ? { error: execution.error } : {}),
				...(result === undefined ? {} : { result: compactBuildResult(result, receipts) }),
				logs: execution.logs ?? [],
			};
		}),
	).pipe(
		Effect.catchTag("CodeModeExecutionError", (error) =>
			Effect.succeed({ ok: false, error: error.message, logs: [] }),
		),
		(effect) =>
			withTelemetryCorrelation(effect, {
				attemptId: usageContext.attemptId,
				runId: usageContext.runId,
			}),
	);
	// Closing the scope stops child work before taking this immutable final snapshot.
	const output = yield* withWholeCharacters({
		...executed,
		builds: structuredClone([...(yield* sketchi.builds)]),
	});
	yield* usage.capture({
		context: usageContext,
		durationMs: (yield* Clock.currentTimeMillis) - startedAt,
		operation: "execute",
		requestBody: input,
		responseBody: output,
		surface: "mcp",
	});
	return output;
});
/**
 * Execute results go to a model, which reads artifact URLs and issues, not
 * exports: unlike the HTTP API, inline nothing and include PNG by default.
 * Builders reject invalid specs and quality/export validation failures before
 * rendering PNG. Explicit format lists still win, including an empty list.
 */
function withModelDelivery(request: unknown): unknown {
	if (!Predicate.isObject(request)) return request;
	if (request.options !== undefined && !Predicate.isObject(request.options)) return request;
	return {
		...request,
		options: {
			...request.options,
			...(request.options?.artifactFormats === undefined
				? { artifactFormats: ["scene", "excalidraw", "png"] }
				: {}),
			...(request.options?.inlineArtifacts === undefined ? { inlineArtifacts: [] } : {}),
		},
	};
}
const deliver = Effect.fn("studio.mcp.deliver")(function* <A extends PatchResult, R>(
	request: unknown,
	workflow: Effect.Effect<A, never, R | BuildRuntimeEnvironment>,
	deadline: number,
) {
	const defaulted =
		Predicate.isObject(request) &&
		(request.options === undefined ||
			(Predicate.isObject(request.options) && request.options.artifactFormats === undefined));
	const result = yield* workflow.pipe(
		Effect.updateService(BuildRuntimeEnvironment, (capabilities) => ({
			...capabilities,
			fillNamedLogos: true,
			...(defaulted
				? {
						defaultPng: { deadlineMillis: deadline, hint: DEFAULT_PNG_UNAVAILABLE_HINT },
					}
				: {}),
		})),
	);
	if (result.ok || result.status !== "export_failed") return result;
	return {
		...result,
		issues: [
			...result.issues,
			...Arr.map(
				Arr.filter(
					result.issues,
					(issue) => issue.code === "render_failed" && issue.stage === "export",
				),
				(issue) => ({
					...issue,
					code: "png_unavailable" as const,
					severity: "warning" as const,
					message: `PNG unavailable: ${issue.message}`,
				}),
			),
		],
	};
});
/** Builds and patches reach the model with Studio's delivery; lookups pass through. */
function withStudioDelivery<R>(
	operation: RunnableCodeModeOperation<R>,
	deadline: number,
): RunnableCodeModeOperation<R | BuildRuntimeEnvironment> {
	switch (operation.kind) {
		case "build":
			return {
				...operation,
				run: (input) => deliver(input, operation.run(withModelDelivery(input)), deadline),
			};
		case "patch":
			return {
				...operation,
				run: (input) => deliver(input, operation.run(withModelDelivery(input)), deadline),
			};
		case "lookup":
			return operation;
	}
}
