import { Effect, type Layer, ManagedRuntime, Record, Result } from "effect";
import { type BuildReceipt } from "./build-receipts";
import { type OfferedOperationCalls, type RunnableCodeModeOperation } from "./operation";
import { codeModeOperationMap } from "./operation-map";

/** @public The encoded request and Promise result of one offered operation. */
export type SketchiCall<Operation extends RunnableCodeModeOperation<unknown>> = (
	input: Operation["request"]["Encoded"],
) => Promise<Effect.Success<ReturnType<Operation["run"]>>>;

/** @public */
export type SketchiCalls<Operations extends readonly RunnableCodeModeOperation<unknown>[]> =
	OfferedOperationCalls<
		Operations,
		{
			[Op in Operations[number] as Op["name"]]: SketchiCall<Op>;
		}
	>;

/** @public */
export interface SketchiScriptRun<
	Operations extends readonly RunnableCodeModeOperation<unknown>[],
> {
	readonly sketchi: SketchiCalls<Operations>;
	readonly builds: () => readonly BuildReceipt[];
}

export type SketchiClient<Operations extends readonly RunnableCodeModeOperation<unknown>[]> =
	SketchiCalls<Operations> & {
		/** Call once per script. Aborting the signal interrupts that script's calls and rejects later ones. */
		readonly scriptRun: (options?: {
			readonly signal?: AbortSignal;
		}) => SketchiScriptRun<Operations>;
		readonly dispose: () => Promise<void>;
	};

/** Call the offered operations directly, or use `scriptRun` for a sandbox with per-script receipts. */
export function sketchiClient<
	R,
	E,
	const Operations extends readonly RunnableCodeModeOperation<NoInfer<R>>[],
>(host: {
	readonly operations: Operations;
	readonly services: Layer.Layer<R, E>;
}): SketchiClient<Operations> {
	const operations: readonly RunnableCodeModeOperation<R>[] = [...host.operations];
	if (operations.some(({ name }) => name === "dispose" || name === "scriptRun")) {
		throw new Error("Code Mode operation names cannot be dispose or scriptRun.");
	}
	const runtime = ManagedRuntime.make(host.services);
	const promiseCalls = (
		calls: Readonly<Partial<Record<string, (input: unknown) => Effect.Effect<unknown, never, R>>>>,
		options?: { readonly signal?: AbortSignal },
	) =>
		Record.filterMap(calls, (call) => {
			if (call === undefined) return Result.failVoid;
			// A synchronous build can finish before runPromise reads an already-aborted signal.
			return Result.succeed((input: unknown) =>
				runtime.runPromise(options?.signal?.aborted ? Effect.interrupt : call(input), options),
			);
		}) as SketchiCalls<Operations>;
	const direct = Record.fromEntries(operations.map(({ name, run }) => [name, run] as const));
	return {
		...promiseCalls(direct),
		scriptRun: (options?: { readonly signal?: AbortSignal }) => {
			const { calls, builds } = Effect.runSync(codeModeOperationMap(operations));
			return {
				sketchi: promiseCalls(calls, options),
				builds: () => Effect.runSync(builds),
			};
		},
		dispose: () => runtime.dispose(),
	};
}
