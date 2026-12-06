import type { AgUiSchema } from "effect/ai";
import { Allow, parse } from "partial-json";
import { isFailedToolResult, messageText } from "./studio-chat-request";

export type ChatStatus = "ready" | "submitted" | "streaming" | "error";
export interface ChatToolPart {
	readonly type: `tool-${string}`;
	readonly toolCallId: string;
	readonly state: "input-streaming" | "input-available" | "output-available" | "output-error";
	readonly input?: unknown;
	readonly output?: unknown;
	readonly errorText?: string;
}
/** Presentation only. The conversation and HTTP protocol use AG-UI messages. */
export interface ChatMessage {
	readonly id: string;
	readonly role: "user" | "assistant";
	readonly parts: ReadonlyArray<
		| {
				readonly type: "text" | "reasoning";
				readonly text: string;
				readonly state?: "streaming" | "done";
		  }
		| ChatToolPart
	>;
}
export function parseToolJson(text: string, partial = false): unknown {
	try {
		// AG-UI streams argument fragments. Partial parsing is only for the live preview;
		// completed calls and results must be valid JSON before replay.
		return partial ? parse(text, Allow.STR | Allow.OBJ | Allow.ARR) : JSON.parse(text);
	} catch {
		return undefined;
	}
}
// A tool result message is never replaced once it arrives, so its parsed
// output is computed once and keeps its identity for the caches downstream.
const toolOutputs = new WeakMap<AgUiSchema.ToolMessage, unknown>();
function toolOutput(result: AgUiSchema.ToolMessage): unknown {
	if (!toolOutputs.has(result)) toolOutputs.set(result, parseToolJson(messageText(result)));
	return toolOutputs.get(result);
}

export function chatMessageViews(
	messages: ReadonlyArray<AgUiSchema.Message>,
	completed: ReadonlySet<string>,
): ChatMessage[] {
	const results = new Map<string, AgUiSchema.ToolMessage>();
	for (const message of messages)
		if (message.role === "tool") results.set(message.toolCallId, message);
	return messages.flatMap((message): ChatMessage[] => {
		if (message.role === "reasoning")
			return [
				{
					id: message.id,
					role: "assistant",
					parts: [
						{
							type: "reasoning",
							text: message.content,
							state: completed.has(message.id) ? "done" : "streaming",
						},
					],
				},
			];
		if (message.role !== "user" && message.role !== "assistant") return [];
		const text = messageText(message);
		const parts: ChatMessage["parts"][number][] = text ? [{ type: "text", text }] : [];
		if (message.role === "assistant")
			for (const call of message.toolCalls ?? []) {
				const result = results.get(call.id);
				parts.push({
					type: `tool-${call.function.name}`,
					toolCallId: call.id,
					input: parseToolJson(call.function.arguments, !completed.has(call.id) && !result),
					...(result
						? isFailedToolResult(result)
							? { state: "output-error", errorText: result.error ?? messageText(result) }
							: { state: "output-available", output: toolOutput(result) }
						: { state: completed.has(call.id) ? "input-available" : "input-streaming" }),
				});
			}
		return [{ id: message.id, role: message.role, parts }];
	});
}
