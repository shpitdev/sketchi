import "@tanstack/react-start/server-only";

import { Effect, Exit, Option, Predicate, Ref } from "effect";
import { type CodeModeUsageCaptureInput, StudioCodeModeUsage } from "../build/usage-events.server";

function deliveryFailure(exit: Exit.Exit<unknown, unknown>): string | undefined {
	if (Exit.isFailure(exit)) return "The MCP call ended before the server had a response to send.";
	return Predicate.hasProperty(exit.value, "isError") && exit.value.isError === true
		? "The MCP server could not encode this result and answered with an internal tool error."
		: undefined;
}

/**
 * Holds a tool's usage event until the MCP server has encoded its result, so a result it could not
 * encode is logged as an error. An "ok" event says the server had a response to send, not that the
 * client received it.
 */
export const captureUsageOnDelivery = <A, E, R>(call: Effect.Effect<A, E, R>) =>
	Effect.gen(function* () {
		const usage = yield* StudioCodeModeUsage;
		const held = yield* Ref.make(Option.none<CodeModeUsageCaptureInput>());
		return yield* call.pipe(
			Effect.provideService(StudioCodeModeUsage, {
				...usage,
				capture: (input) => Ref.set(held, Option.some(input)),
			}),
			Effect.onExit((exit) =>
				Effect.flatMap(
					Ref.get(held),
					Option.match({
						onNone: () => Effect.void,
						onSome: (input) => {
							const error = deliveryFailure(exit);
							return usage.capture(
								error === undefined || !Predicate.isObject(input.responseBody)
									? input
									: { ...input, responseBody: { ...input.responseBody, ok: false, error } },
							);
						},
					}),
				),
			),
		);
	});
