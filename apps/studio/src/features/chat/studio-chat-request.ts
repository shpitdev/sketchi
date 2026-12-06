import { Predicate } from "effect";
import type { AgUiSchema } from "effect/ai";
import { studioRequestResult } from "./studio-model-result";

/** The most messages one Studio chat request may carry. */
export const MAX_CHAT_MESSAGES = 64;
/** The most characters one Studio chat request's messages may serialize to, tool payloads included. */
export const MAX_CHAT_TOTAL_CHARACTERS = 32_000;

export function messageText(message: AgUiSchema.Message | undefined): string {
	if (!message || !("content" in message)) return "";
	if (typeof message.content === "string") return message.content;
	return Array.isArray(message.content)
		? message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("")
		: "";
}

export function isFailedToolResult(message: AgUiSchema.ToolMessage): boolean {
	const marker = message.metadata?.["effect/ai"];
	return (
		message.error !== undefined ||
		(typeof marker === "object" &&
			marker !== null &&
			"isFailure" in marker &&
			marker.isFailure === true)
	);
}

/**
 * A build result as the request format before results were sent compact carried it: the
 * artifact id nested in `artifact`, every issue whole and each failed check whole. The request
 * limits count that form, so a conversation keeps the history it kept then and the model reads
 * no more of it.
 */
function countedResult(output: unknown, logos: readonly string[] | undefined): unknown {
	if (!Predicate.isObject(output) || typeof output["ok"] !== "boolean") return output;
	const artifact = output["artifact"];
	const artifactId = Predicate.isObject(artifact) ? artifact["artifactId"] : undefined;
	const quality = Predicate.isObject(output["quality"]) ? output["quality"] : undefined;
	const checks = quality?.["checks"];
	return {
		ok: output["ok"],
		...(typeof output["status"] === "string" ? { status: output["status"] } : {}),
		...(typeof output["buildId"] === "string" ? { buildId: output["buildId"] } : {}),
		...(typeof artifactId === "string" ? { artifact: { artifactId } } : {}),
		issues: Array.isArray(output["issues"]) ? output["issues"] : [],
		...(quality && typeof quality["accepted"] === "boolean"
			? {
					quality: {
						accepted: quality["accepted"],
						...(typeof quality["score"] === "number" ? { score: quality["score"] } : {}),
						...(typeof quality["threshold"] === "number"
							? { threshold: quality["threshold"] }
							: {}),
						checks: Array.isArray(checks)
							? checks.filter((check) => Predicate.isObject(check) && check["passed"] === false)
							: [],
					},
				}
			: {}),
		...(logos ? { logos } : {}),
	};
}

function parseJson(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

/**
 * The conversation as a request sends it: user messages, and each assistant message's text and
 * the tool calls that have a result, each result right after its call and compacted. Reasoning
 * and unfinished calls stay in the browser. Returns the ids of the calls that saved a diagram,
 * and each sent message in the form the request limits count.
 */
function requestConversation(messages: readonly AgUiSchema.Message[]) {
	const results = new Map<string, AgUiSchema.ToolMessage>();
	for (const message of messages)
		if (message.role === "tool") results.set(message.toolCallId, message);
	const saved = new Set<string>();
	const counted = new Map<AgUiSchema.Message, unknown>();
	const sent = messages.flatMap((message): AgUiSchema.Message[] => {
		if (message.role === "user") {
			const user: AgUiSchema.UserMessage = {
				id: message.id,
				role: "user",
				content: messageText(message),
			};
			return [user];
		}
		if (message.role !== "assistant") return [];
		const calls: AgUiSchema.ToolCall[] = [];
		const sentResults: AgUiSchema.ToolMessage[] = [];
		for (const call of message.toolCalls ?? []) {
			const result = results.get(call.id);
			const input = parseJson(call.function.arguments);
			if (!result || input === undefined) continue;
			calls.push({
				id: call.id,
				type: "function",
				function: { name: call.function.name, arguments: JSON.stringify(input) },
			});
			const id = `result-${call.id}`;
			if (isFailedToolResult(result)) {
				const error = result.error ?? messageText(result);
				sentResults.push({ id, role: "tool", toolCallId: call.id, content: error, error });
				continue;
			}
			const output = parseJson(messageText(result));
			const compact = studioRequestResult(output);
			if (compact.ok) saved.add(call.id);
			const sentResult: AgUiSchema.ToolMessage = {
				id,
				role: "tool",
				toolCallId: call.id,
				content: JSON.stringify(compact),
			};
			counted.set(sentResult, {
				...sentResult,
				content: JSON.stringify(countedResult(output, compact.logos)),
			});
			sentResults.push(sentResult);
		}
		const content = messageText(message);
		if (!content && calls.length === 0) return [];
		const assistant: AgUiSchema.AssistantMessage = {
			id: message.id,
			role: "assistant",
			...(content ? { content } : {}),
			...(calls.length > 0 ? { toolCalls: calls } : {}),
		};
		counted.set(assistant, { ...assistant, content, toolCalls: calls });
		return [assistant, ...sentResults];
	});
	return { sent, saved, counted };
}

/**
 * The messages a Studio chat request sends: each earlier build as its compact result, and only
 * as many of the latest exchanges as the request limits hold. An exchange is a user message and
 * the replies after it; older exchanges are dropped first, and the latest one always goes, so a
 * request too large on its own still reaches the server, which says so. When the exchange that
 * saved the latest diagram does not fit whole, its build call and result still go ahead of the
 * newer exchanges, within the same limits: every edit sends its diagram's complete spec and
 * builds on that one, and the result carries the logos it drew.
 */
export function studioChatRequestMessages(
	messages: readonly AgUiSchema.Message[],
): AgUiSchema.Message[] {
	const { sent, saved, counted } = requestConversation(messages);
	const savedBuild = (message: AgUiSchema.Message): message is AgUiSchema.AssistantMessage =>
		message.role === "assistant" && (message.toolCalls ?? []).some((call) => saved.has(call.id));
	const exchanges: AgUiSchema.Message[][] = [];
	for (const message of sent) {
		const current = exchanges.at(-1);
		if (message.role === "user" || !current) exchanges.push([message]);
		else current.push(message);
	}
	const latestSave = exchanges.findLastIndex((exchange) => exchange.some(savedBuild));
	// The exchange cut to the diagram it saved: the reply's last accepted build call and its result.
	const pinned = ((): AgUiSchema.Message[] => {
		const exchange = exchanges[latestSave] ?? [];
		const reply = exchange.findLast(savedBuild);
		const call = reply?.toolCalls?.findLast((candidate) => saved.has(candidate.id));
		const result = exchange.find(
			(message) => message.role === "tool" && message.toolCallId === call?.id,
		);
		if (!reply || !call || !result) return [];
		const only: AgUiSchema.AssistantMessage = {
			id: reply.id,
			role: "assistant",
			toolCalls: [call],
		};
		counted.set(only, { ...only, content: "" });
		return [only, result];
	})();
	// A sent message is no longer than its counted form for any well-formed build result; the
	// request as sent is checked too, so the server never refuses one the limits passed.
	const fits = (kept: readonly AgUiSchema.Message[][]) => {
		const flat = kept.flat();
		return (
			flat.length <= MAX_CHAT_MESSAGES &&
			JSON.stringify(flat.map((message) => counted.get(message) ?? message)).length <=
				MAX_CHAT_TOTAL_CHARACTERS &&
			JSON.stringify(flat).length <= MAX_CHAT_TOTAL_CHARACTERS
		);
	};
	let kept: AgUiSchema.Message[][] = [];
	let oldest = exchanges.length;
	for (let index = exchanges.length - 1; index >= 0; index -= 1) {
		const candidate = [exchanges[index] ?? [], ...kept];
		// Room stays for the saved diagram while it is older than every exchange kept.
		const tried = latestSave < index ? [pinned, ...candidate] : candidate;
		if (kept.length > 0 && !fits(tried)) break;
		kept = candidate;
		oldest = index;
	}
	if (latestSave >= 0 && latestSave < oldest && fits([pinned, ...kept])) kept = [pinned, ...kept];
	return kept.flat();
}
