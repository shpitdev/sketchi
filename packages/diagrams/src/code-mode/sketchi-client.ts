import { Effect, type Layer, ManagedRuntime, Record } from "effect";
import { type CodeModeOperation } from "./operation";
import { codeModeOperationMap } from "./operation-map";

/**
 * The Promise form of the operation map, for a sandbox that calls host functions. The client owns
 * the runtime built from `services` until `dispose`.
 */
export function sketchiClient<R, E>(host: {
	readonly operations: readonly CodeModeOperation<R>[];
	readonly services: Layer.Layer<R, E>;
}) {
	const runtime = ManagedRuntime.make(host.services);
	return {
		/**
		 * Call once per script: `sketchi` is the namespace to expose, and `builds` lists the receipts
		 * of that script alone. Aborting `signal` interrupts the script's calls; later calls reject
		 * without running.
		 */
		scriptRun: (options?: { readonly signal?: AbortSignal }) => {
			const { calls, builds } = Effect.runSync(codeModeOperationMap(host.operations));
			return {
				sketchi: Record.map(
					calls,
					// runPromise starts the effect before it reads the signal, and an in-memory build
					// finishes in that first synchronous run.
					(call) => (input: unknown) =>
						runtime.runPromise(options?.signal?.aborted ? Effect.interrupt : call(input), options),
				),
				builds: () => Effect.runSync(builds),
			};
		},
		dispose: () => runtime.dispose(),
	};
}
