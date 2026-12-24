import "@tanstack/react-start/server-only";
import type { AnthropicClient } from "@effect/ai-anthropic";
import { Result, Schema, Stream } from "effect";

type Event = AnthropicClient.MessageStreamEvent;
type ToolCallStart = Extract<Event, { type: "content_block_start" }>;
const UNREADABLE_INPUT = '{"error":"The input was not valid JSON."}';
const json = Schema.decodeUnknownResult(Schema.fromJsonString(Schema.Unknown));
const MAX_EXTRA_BRACKETS = 3;

function withoutExtraBrackets(input: string): string | undefined {
	let text = input.trimEnd();
	for (let extra = 0; extra < MAX_EXTRA_BRACKETS && /[}\]]$/u.test(text); extra += 1) {
		text = text.slice(0, -1).trimEnd();
		if (Result.isSuccess(json(text))) return text;
	}
	return undefined;
}

/**
 * Effect Anthropic 4.1.4 parses a tool call's input at content_block_stop, before
 * message_delta reports max_tokens, and fails the run on a truncated call. Hold a stop
 * whose input does not parse until the stop reason arrives: at max_tokens drop it, so
 * the partial call never runs. EOF replays it to the native parser, which fails the run.
 * This adapter does not retry: Studio's reply policy owns the single empty-length retry.
 *
 * With eager input streaming the provider no longer checks a finished call's JSON. A call that is
 * whole apart from extra closing brackets is sent again without them. Any other is sent again
 * with an input no tool accepts, so the model hears about it and can resend.
 */
export function preserveOutputLimit<E, R>(source: Stream.Stream<Event, E, R>) {
	return Stream.suspend(() => {
		const inputs = new Map<number, string>();
		const starts = new Map<number, ToolCallStart>();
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
		const refusable = (event: Event): Event[] => {
			const start = event.type === "content_block_stop" ? starts.get(event.index) : undefined;
			if (start?.content_block.type !== "tool_use" || !malformed(event)) return [event];
			const { index } = start;
			const repaired = withoutExtraBrackets(inputs.get(index) ?? "");
			const id = `${start.content_block.id}_${repaired === undefined ? "unreadable" : "repaired"}`;
			return [
				{ ...start, content_block: { ...start.content_block, id } },
				{
					type: "content_block_delta",
					index,
					delta: { type: "input_json_delta", partial_json: repaired ?? UNREADABLE_INPUT },
				},
				event,
			];
		};
		return source.pipe(
			Stream.map((event): Event[] => {
				if (event.type === "content_block_start" && event.content_block.type === "tool_use") {
					inputs.set(event.index, "");
					starts.set(event.index, event);
				}
				if (event.type === "content_block_delta" && event.delta.type === "input_json_delta") {
					const input = inputs.get(event.index);
					if (input !== undefined) inputs.set(event.index, input + event.delta.partial_json);
				}
				if (event.type === "message_delta")
					return [
						...(event.delta.stop_reason === "max_tokens"
							? flush().filter((held) => !malformed(held))
							: flush().flatMap(refusable)),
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
