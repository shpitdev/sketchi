// @effect-diagnostics globalConsoleInEffect:off globalJsonInEffect:off -- The scenario CLI writes its exact formatted JSON output and errors to native stdout/stderr for its external grader.
import { Duration, Effect, Fiber, FileSystem, Option, Result, Schema, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import type { PlatformError } from "effect/PlatformError";
import {
	type ScenarioEvaluation,
	evaluateScenarioDiagram,
	type ScenarioCheck,
} from "./lib/evaluate";
import path from "node:path";

import { NodeRuntime, NodeServices } from "@effect/platform-node";
import {
	candidateFromText,
	enforceCandidateRequestRequirements,
	extractJsonObject,
} from "@sketchi/diagrams/generate/parse-answer";

import { parseCliOptions, resolveGeneratorCommand, usage } from "./lib/cli-options";
import { candidateFromMcpResult } from "./lib/mcp-results";
import { buildScenarioPrompt, toDiagramGenerationPrompt } from "./lib/prompt";
import { editabilityMetrics } from "./lib/scene-editability";
import {
	type DiagramScenario,
	diagramScenarios,
	getDiagramScenario,
} from "./lib/diagram-scenarios";

class ScenarioToolError extends Schema.TaggedError<
	ScenarioToolError,
	{ readonly brand: unique symbol }
>()("ScenarioToolError", {
	cause: Schema.optionalKey(Schema.Defect()),
	message: Schema.String,
}) {}

export class ScenarioCliUsageError extends Schema.TaggedError<
	ScenarioCliUsageError,
	{ readonly brand: unique symbol }
>()("ScenarioCliUsageError", {
	cause: Schema.optionalKey(Schema.Defect()),
	message: Schema.String,
}) {}

/**
 * At the timeout the generator's process group gets SIGTERM, and SIGKILL if it is still running
 * after this grace period.
 */
const generatorKill = { killSignal: "SIGTERM", forceKillAfter: "2 seconds" } as const;
/** How long output may keep arriving after the generator exits or is killed. */
const outputGrace = "1 second";

function scenarioToolError(message: string, cause?: unknown): ScenarioToolError {
	return ScenarioToolError.make({ cause, message });
}

function scenarioUsageError(message: string, cause?: unknown): ScenarioCliUsageError {
	return ScenarioCliUsageError.make({ cause, message });
}

function parseScenarioOptions(argv: readonly string[]) {
	return Effect.try({
		try: () => parseCliOptions(argv),
		catch: (cause) =>
			scenarioUsageError(
				cause instanceof Error ? cause.message : "Unable to parse options.",
				cause,
			),
	});
}

function selectScenarios(
	all: boolean,
	scenarioId: string | undefined,
): Effect.Effect<readonly DiagramScenario[], ScenarioCliUsageError> {
	if (all) return Effect.succeed(diagramScenarios);
	return Effect.try({
		try: () => [getDiagramScenario(scenarioId ?? "")],
		catch: (cause) =>
			scenarioUsageError(cause instanceof Error ? cause.message : "Unknown scenario.", cause),
	});
}

function resolveScenarioGeneratorCommand(
	options: Parameters<typeof resolveGeneratorCommand>[0],
): Effect.Effect<string | undefined, ScenarioCliUsageError> {
	return Effect.try({
		try: () => resolveGeneratorCommand(options),
		catch: (cause) =>
			scenarioUsageError(
				cause instanceof Error ? cause.message : "Unable to resolve the generator command.",
				cause,
			),
	});
}

function generatorFailure(command: string, error: PlatformError): ScenarioToolError {
	const cause = error.reason.cause;
	const detail = cause instanceof Error && cause.message.trim().length > 0 ? cause.message : "";
	return scenarioToolError(
		error.reason.method === "fromWritable(stdin)"
			? `Unable to write stdin to ${command}: ${detail}`
			: detail || `Unable to start ${command}.`,
		error,
	);
}

/**
 * Runs a generator shell command with the prompt on stdin and returns its stdout. Fails with
 * `Generator command <timed out | was terminated by SIGNAL | exited with N>.` and its stderr;
 * the external grader reads that text.
 */
export const runGenerator = Effect.fn("diagramScenarios.runGenerator")(function* (
	command: string,
	stdin: string,
	env: Readonly<Record<string, string>>,
	timeout: Duration.Input = "120 seconds",
) {
	return yield* Effect.scoped(
		Effect.gen(function* () {
			const handle = yield* ChildProcess.make(command, {
				...generatorKill,
				env,
				extendEnv: true,
				shell: true,
				stdin: Stream.make(new TextEncoder().encode(stdin)),
			});
			// The spawner signals the process group as soon as the shell exits nonzero. Unreferenced,
			// the group's descendants keep the output grace below; re-referencing on scope close
			// lets the spawner terminate the group then.
			const reference = yield* handle.unref;
			yield* Effect.addFinalizer(() => Effect.ignore(reference));
			const stdout: Uint8Array[] = [];
			const stderr: Uint8Array[] = [];
			const collect = (stream: typeof handle.stdout, into: Uint8Array[]) =>
				Stream.runForEach(stream, (chunk) => Effect.sync(() => into.push(chunk)));
			const output = yield* Effect.all(
				[collect(handle.stdout, stdout), collect(handle.stderr, stderr)],
				{ concurrency: "unbounded", discard: true },
			).pipe(Effect.ignore, Effect.forkScoped);
			const status = yield* handle.exitStatus.pipe(Effect.timeoutOption(timeout));
			if (Option.isNone(status)) yield* handle.kill(generatorKill).pipe(Effect.ignore);
			yield* Fiber.join(output).pipe(Effect.timeoutOption(outputGrace));
			const text = (chunks: Uint8Array[]) => Buffer.concat(chunks).toString("utf8");

			const exitDescription = Option.match(status, {
				onNone: () => "timed out",
				onSome: (exit) =>
					exit._tag === "Signaled"
						? `was terminated by ${exit.signal}`
						: exit.code === 0
							? undefined
							: `exited with ${exit.code}`,
			});
			if (exitDescription === undefined) return text(stdout);
			return yield* scenarioToolError(`Generator command ${exitDescription}.\n${text(stderr)}`);
		}),
	).pipe(
		Effect.catchTag("PlatformError", (error) => Effect.fail(generatorFailure(command, error))),
	);
});

function runCommand(
	command: string,
	scenario: DiagramScenario,
	stdin: string,
	run: { readonly repeat: number; readonly runIndex: number },
) {
	return runGenerator(command, stdin, {
		SKETCHI_SCENARIO_DIFFICULTY: scenario.difficulty,
		SKETCHI_SCENARIO_ID: scenario.id,
		SKETCHI_SCENARIO_REPEAT: String(run.repeat),
		SKETCHI_SCENARIO_RUN_INDEX: String(run.runIndex),
		SKETCHI_SCENARIO_RUN_NUMBER: String(run.runIndex + 1),
		SKETCHI_SCENARIO_TITLE: scenario.title,
	});
}

function fileError(action: string, filePath: string) {
	return Effect.mapError((cause) =>
		scenarioToolError(`Unable to ${action} file ${filePath}.`, cause),
	);
}

const writeScenarioFile = Effect.fn("diagramScenarios.writeFile")(function* (
	filePath: string,
	value: string,
	format: "JSON" | "text",
) {
	const fs = yield* FileSystem.FileSystem;
	yield* fs
		.makeDirectory(path.dirname(filePath), { recursive: true })
		.pipe(fileError(`prepare ${format}`, filePath));
	yield* fs.writeFileString(filePath, value).pipe(fileError(`write ${format}`, filePath));
});

function writeJson(filePath: string, value: unknown) {
	return writeScenarioFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "JSON");
}

const readText = Effect.fn("diagramScenarios.readInput")(function* (filePath: string) {
	const fs = yield* FileSystem.FileSystem;
	const bytes = yield* fs.readFile(filePath).pipe(fileError("read input", filePath));
	// Keep a leading UTF-8 BOM in saved candidates; readFileString would strip it.
	return new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
});

interface ScenarioRunEvaluation {
	readonly candidateOutput: string;
	readonly checks?: readonly ScenarioCheck[];
	readonly evaluation?: ScenarioEvaluation;
	readonly error?: string;
}

const isResponseEnvelope = Schema.is(Schema.Struct({ diagram: Schema.Unknown }));

const evaluateCandidate = Effect.fn("diagramScenarios.evaluateCandidate")(function (
	scenario: DiagramScenario,
	candidateOutput: string,
): Effect.Effect<ScenarioRunEvaluation> {
	// Retained renderer/adapter internals can still throw; preserve the original per-candidate seam.
	return Effect.try({
		try: () =>
			Result.gen(function* () {
				const diagram: unknown = extractJsonObject(candidateOutput);
				const mcp = yield* candidateFromMcpResult(diagram, scenario.diagramType);
				if (Option.isSome(mcp)) {
					if (!mcp.value.ok) return { candidateOutput, checks: [mcp.value.check] };
					const evaluation = yield* evaluateScenarioDiagram(scenario, mcp.value.diagram);
					return {
						candidateOutput,
						evaluation: { ...evaluation, checks: [...evaluation.checks, mcp.value.check] },
					};
				}
				if (isResponseEnvelope(diagram)) {
					const request = { model: "command", prompt: toDiagramGenerationPrompt(scenario) };
					const generated = candidateFromText({
						model: request.model,
						provider: "fixture",
						text: candidateOutput,
					});
					const candidate = enforceCandidateRequestRequirements(generated, request);
					const modelDiagram = generated.diagram;
					if (!modelDiagram || modelDiagram.type !== scenario.diagramType)
						return {
							candidateOutput,
							error: [candidate.error ?? "No generated diagram.", ...candidate.diagnostics].join(
								" ",
							),
						};
					const evaluation = yield* evaluateScenarioDiagram(
						scenario,
						candidate.diagram ?? modelDiagram,
						modelDiagram,
					);
					return { candidateOutput, evaluation };
				}
				const evaluation = yield* evaluateScenarioDiagram(scenario, diagram);
				return { candidateOutput, evaluation };
			}),
		catch: (cause) =>
			scenarioToolError(
				cause instanceof Error ? cause.message : "Unable to evaluate candidate.",
				cause,
			),
	}).pipe(
		Effect.flatMap(Effect.fromResult),
		Effect.catch((error) => Effect.succeed({ candidateOutput, error: error.message })),
	);
});

function outputPathForScenario(input: {
	readonly out: string | undefined;
	readonly outDir: string | undefined;
	readonly repeat: number;
	readonly runIndex: number;
	readonly scenarioId: string;
}): string | undefined {
	if (input.outDir) {
		return path.join(
			input.outDir,
			`${scenarioRunFileStem(input.scenarioId, input.runIndex, input.repeat)}.excalidraw`,
		);
	}
	return input.out;
}

function candidatePathForScenario(input: {
	readonly candidateOutDir: string | undefined;
	readonly repeat: number;
	readonly runIndex: number;
	readonly scenarioId: string;
}): string | undefined {
	return input.candidateOutDir
		? path.join(
				input.candidateOutDir,
				`${scenarioRunFileStem(input.scenarioId, input.runIndex, input.repeat)}.candidate.txt`,
			)
		: undefined;
}

function scenarioRunFileStem(scenarioId: string, runIndex: number, repeat: number): string {
	return repeat > 1 ? `${scenarioId}.run-${String(runIndex + 1).padStart(3, "0")}` : scenarioId;
}

function evaluateScenario(
	scenario: DiagramScenario,
	input: {
		readonly generatorCommand: string | undefined;
		readonly input: string | undefined;
		readonly repeat: number;
		readonly runIndex: number;
		readonly useFixture: boolean;
	},
): Effect.Effect<
	ScenarioRunEvaluation,
	ScenarioToolError,
	FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
> {
	if (input.useFixture) {
		const candidateOutput = JSON.stringify(scenario.expectedDiagram, null, 2);
		return evaluateCandidate(scenario, candidateOutput);
	}

	if (input.input) {
		return readText(input.input).pipe(
			Effect.flatMap((candidateOutput) => evaluateCandidate(scenario, candidateOutput)),
		);
	}

	if (input.generatorCommand) {
		return runCommand(input.generatorCommand, scenario, buildScenarioPrompt(scenario), {
			repeat: input.repeat,
			runIndex: input.runIndex,
		}).pipe(Effect.flatMap((candidateOutput) => evaluateCandidate(scenario, candidateOutput)));
	}

	return Effect.fail(
		scenarioToolError(`Choose --fixture, --input, or --generator-command.\n\n${usage()}`),
	);
}

export const runScenarioCli = Effect.fn("diagramScenarios.cli")(function* (
	argv: readonly string[],
) {
	const options = yield* parseScenarioOptions(argv);

	if (options.list) {
		console.log(
			JSON.stringify(
				diagramScenarios.map((scenario) => ({
					id: scenario.id,
					diagramType: scenario.diagramType,
					title: scenario.title,
					description: scenario.description,
					prompt: scenario.prompt,
					difficulty: scenario.difficulty,
					tags: scenario.tags,
				})),
				null,
				2,
			),
		);
		return;
	}

	if (options.all && options.input) {
		return yield* Effect.fail(scenarioUsageError("--input can only be used with one --scenario."));
	}
	if (options.all && options.out) {
		return yield* Effect.fail(
			scenarioUsageError("--out can only be used with one --scenario. Use --out-dir for --all."),
		);
	}
	if (options.repeat > 1 && options.out) {
		return yield* Effect.fail(
			scenarioUsageError("--out can only be used with --repeat 1. Use --out-dir."),
		);
	}
	if (!options.all && !options.scenarioId) {
		return yield* Effect.fail(scenarioUsageError(`Missing --scenario.\n\n${usage()}`));
	}

	const scenarios = yield* selectScenarios(options.all, options.scenarioId);
	const generatorCommand = yield* resolveScenarioGeneratorCommand(options);
	if (!options.useFixture && !options.input && !generatorCommand) {
		return yield* Effect.fail(
			scenarioUsageError(`Choose --fixture, --input, or --generator-command.\n\n${usage()}`),
		);
	}

	const runs = Array.from({ length: options.repeat }, (_, runIndex) =>
		scenarios.map((scenario) => ({ runIndex, scenario })),
	).flat();
	const results = yield* Effect.forEach(runs, ({ runIndex, scenario }) =>
		evaluateScenario(scenario, {
			generatorCommand,
			input: options.input,
			repeat: options.repeat,
			runIndex,
			useFixture: options.useFixture,
		}).pipe(
			Effect.flatMap((result) => {
				const out = outputPathForScenario({
					out: options.out,
					outDir: options.outDir,
					repeat: options.repeat,
					runIndex,
					scenarioId: scenario.id,
				});
				const candidateOut = candidatePathForScenario({
					candidateOutDir: options.candidateOutDir,
					repeat: options.repeat,
					runIndex,
					scenarioId: scenario.id,
				});
				return Effect.all([
					out && result.evaluation
						? writeJson(out, result.evaluation.excalidrawScene)
						: Effect.void,
					candidateOut
						? writeScenarioFile(candidateOut, result.candidateOutput, "text")
						: Effect.void,
					result.evaluation
						? editabilityMetrics(result.evaluation.excalidrawScene.elements)
						: Effect.succeed(undefined),
				]).pipe(
					Effect.map(([, , metrics]) => ({
						scenarioId: scenario.id,
						runIndex,
						runNumber: runIndex + 1,
						ok: result.evaluation?.ok ?? false,
						...(result.error ? { error: result.error, errorTag: "ScenarioToolError" } : {}),
						checks: result.evaluation?.checks ?? result.checks ?? [],
						excalidrawIssues: result.evaluation?.excalidrawValidation.issues ?? [],
						...(metrics ? { metrics } : {}),
						candidateOut,
						out: result.evaluation ? out : undefined,
					})),
				);
			}),
		),
	);

	const ok = results.every((result) => result.ok);
	const output =
		options.all || options.repeat > 1
			? {
					ok,
					evaluationCount: results.length,
					repeat: options.repeat,
					scenarioCount: scenarios.length,
					failedScenarioIds: results
						.filter((result) => !result.ok)
						.map((result) => result.scenarioId)
						.filter((scenarioId, index, scenarioIds) => scenarioIds.indexOf(scenarioId) === index),
					failedEvaluations: results
						.filter((result) => !result.ok)
						.map((result) => ({
							scenarioId: result.scenarioId,
							runNumber: result.runNumber,
						})),
					results,
				}
			: results[0];

	if (options.reportOut) {
		yield* writeJson(options.reportOut, output);
	}
	console.log(JSON.stringify(output, null, 2));
	if (!ok) process.exitCode = 1;
});

export function scenarioCliExitCode(error: { readonly _tag?: string }): number {
	return error._tag === "ScenarioCliUsageError" ? 2 : 1;
}

const main = runScenarioCli(process.argv.slice(2)).pipe(
	Effect.catch((error) =>
		Effect.sync(() => {
			console.error(error.message);
			process.exitCode = scenarioCliExitCode(error);
		}),
	),
);

if (import.meta.main) {
	NodeRuntime.runMain(main.pipe(Effect.provide(NodeServices.layer)));
}
