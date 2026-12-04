import "@tanstack/react-start/server-only";
import type { AnthropicClient } from "@effect/ai-anthropic";
import { Result, Schema, Stream } from "effect";

type Event = AnthropicClient.MessageStreamEvent;
const json = Schema.decodeUnknownResult(Schema.fromJsonString(Schema.Unknown));

/**
 * Effect Anthropic 4.1.4 parses a tool call's input at content_block_stop, before
 * message_delta reports max_tokens, and fails the run on a truncated call. Hold a stop
 * whose input does not parse until the stop reason arrives: at max_tokens drop it, so
 * the partial call never runs; any other reason (or EOF) replays it to the native parser.
 * This adapter does not retry: Studio's reply policy owns the single empty-length retry.
 */
export function preserveOutputLimit<E, R>(source: Stream.Stream<Event, E, R>) {
	return Stream.suspend(() => {
		const inputs = new Map<number, string>();
		let pending: Event[] = [];
		const flush = () => {
			const events = pending;
			pending = [];
			return events;
		};
		const malformed = (event: Event) => {
			if (event.type !== "content_block_stop") return false;
			const input = inputs.get(event.index);
			// The native parser reads an empty input as {}.
			return input !== undefined && input !== "" && Result.isFailure(json(input));
		};
		return source.pipe(
			Stream.map((event): Event[] => {
				if (event.type === "content_block_start" && event.content_block.type === "tool_use")
					inputs.set(event.index, "");
				if (event.type === "content_block_delta" && event.delta.type === "input_json_delta") {
					const input = inputs.get(event.index);
					if (input !== undefined) inputs.set(event.index, input + event.delta.partial_json);
				}
				if (event.type === "message_delta")
					return [
						...(event.delta.stop_reason === "max_tokens"
							? flush().filter((held) => !malformed(held))
							: flush()),
						event,
					];
				if (pending.length > 0 || malformed(event)) {
					pending.push(event);
					return [];
				}
				return [event];
			}),
			Stream.flattenIterable,
			Stream.concat(Stream.suspend(() => Stream.fromIterable(flush()))),
		);
	});
}
