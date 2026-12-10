import { Effect, type Layer, ManagedRuntime, Record } from "effect";
import { type RunnableCodeModeOperation } from "./operation";
import { codeModeOperationMap } from "./operation-map";

type PromiseCalls<Operation extends RunnableCodeModeOperation<unknown>> = {
	[Op in Operation as Op["name"]]: (
		input: Op["request"]["Encoded"],
	) => Promise<Effect.Success<ReturnType<Op["run"]>>>;
};

/** Call the offered operations directly, or use `scriptRun` for a sandbox with per-script receipts. */
export function sketchiClient<
	R,
	E,
	const Operations extends readonly RunnableCodeModeOperation<NoInfer<R>>[],
>(host: { readonly operations: Operations; readonly services: Layer.Layer<R, E> }) {
	const operations: readonly RunnableCodeModeOperation<R>[] = host.operations;
	if (operations.some(({ name }) => name === "dispose" || name === "scriptRun")) {
		throw new Error("Code Mode operation names cannot be dispose or scriptRun.");
	}
	const runtime = ManagedRuntime.make(host.services);
	const promiseCalls = (
		calls: Readonly<Record<string, (input: unknown) => Effect.Effect<unknown, never, R>>>,
		options?: { readonly signal?: AbortSignal },
	) =>
		Record.map(
			calls,
			// A synchronous build can finish before runPromise reads an already-aborted signal.
			(call) => (input: unknown) =>
				runtime.runPromise(options?.signal?.aborted ? Effect.interrupt : call(input), options),
		) as PromiseCalls<Operations[number]>;
	const direct = Record.fromEntries(operations.map(({ name, run }) => [name, run] as const));
	return {
		...promiseCalls(direct),
		/**
		 * Call once per script: `sketchi` is the namespace to expose, and `builds` lists the receipts
		 * of that script alone. Aborting `signal` interrupts the script's calls; later calls reject
		 * without running.
		 */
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
