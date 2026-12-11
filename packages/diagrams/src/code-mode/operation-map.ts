import { Effect, Record, Ref } from "effect";
import { type BuildReceipt, type BuildResult, buildReceipt } from "./build-receipts";
import { type OfferedOperationCalls, type RunnableCodeModeOperation } from "./operation";

/** @public The request and Effect of one offered operation. */
export type CodeModeCall<Operation extends RunnableCodeModeOperation<unknown>> = (
	input: Operation["request"]["Encoded"],
) => ReturnType<Operation["run"]>;

/** @public */
export type CodeModeCalls<Operations extends readonly RunnableCodeModeOperation<unknown>[]> =
	OfferedOperationCalls<
		Operations,
		{
			[Op in Operations[number] as Op["name"]]: CodeModeCall<Op>;
		}
	>;

export interface CodeModeOperationMap<
	Operations extends readonly RunnableCodeModeOperation<unknown>[],
> {
	calls: CodeModeCalls<Operations>;
	builds: Effect.Effect<readonly BuildReceipt[]>;
}

/**
 * The offered operations by name, for one script run: `builds` lists that run's receipts in call
 * order. A build still running when the run is interrupted keeps `status: "incomplete"`.
 */
export const codeModeOperationMap = <
	R,
	const Operations extends readonly RunnableCodeModeOperation<unknown>[],
>(
	operations: Operations & readonly RunnableCodeModeOperation<R>[],
): Effect.Effect<CodeModeOperationMap<Operations>> =>
	Effect.gen(function* () {
		const runnable: readonly RunnableCodeModeOperation<R>[] = operations;
		const receipts = yield* Ref.make<readonly BuildReceipt[]>([]);
		const recorded = Effect.fn("codeMode.build")(function* (
			operation: string,
			build: Effect.Effect<BuildResult, never, R>,
		) {
			const index = yield* Ref.modify(receipts, (current) => [
				current.length,
				[
					...current,
					{ index: current.length, operation, ok: false, status: "incomplete", issues: [] },
				],
			]);
			const result = yield* build;
			const receipt = buildReceipt(operation, index, result);
			yield* Ref.update(receipts, (current) =>
				current.map((value) => (value.index === index ? receipt : value)),
			);
			return result;
		});
		const calls = Record.fromEntries(
			runnable.map((operation): [string, (input: unknown) => Effect.Effect<unknown, never, R>] => [
				operation.name,
				operation.kind === "build"
					? (input) => recorded(operation.name, operation.run(input))
					: operation.run,
			]),
		);
		// Each key comes from the same descriptor as its runner; recording does not change its result.
		return { calls: calls as CodeModeCalls<Operations>, builds: Ref.get(receipts) };
	});
