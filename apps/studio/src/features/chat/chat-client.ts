// @effect-diagnostics cryptoRandomUUIDInEffect:off -- The browser assigns correlation and message IDs in the existing chat wire format.
import { Cause, Effect, Schema, Stream } from "effect";
import { AgUiSchema } from "effect/ai";
import { Sse } from "effect/encoding";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { Atom } from "effect/reactivity";
import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { deriveBuildState } from "./build-result";
import { chatMessageViews, type ChatStatus } from "./chat-message";
import { conversationTurns, messagesLeadingTo, type ContinuedTurns } from "./conversation-turns";
import { messageText, studioChatRequestMessages } from "./studio-chat-request";

interface StudioChatState {
	readonly messages: ReadonlyArray<AgUiSchema.Message>;
	readonly completed: ReadonlySet<string>;
	readonly status: ChatStatus;
	readonly error: string | undefined;
	readonly continued: ContinuedTurns;
}
const emptyChat: StudioChatState = {
	messages: [],
	completed: new Set(),
	status: "ready",
	error: undefined,
	continued: new Map(),
};
function applyChatEvent(
	state: StudioChatState,
	event: AgUiSchema.Event,
	runId: string,
): StudioChatState {
	const update = (
		id: string,
		modify: (message: AgUiSchema.AssistantMessage) => AgUiSchema.AssistantMessage,
	) => {
		const exists = state.messages.some((message) => message.id === id);
		const messages = exists
			? state.messages.map((message) =>
					message.id === id && message.role === "assistant" ? modify(message) : message,
				)
			: [...state.messages, modify({ id, role: "assistant" })];
		return { ...state, messages, status: "streaming" as const };
	};
	switch (event.type) {
		case "RUN_STARTED":
			return { ...state, status: "streaming" };
		case "TEXT_MESSAGE_START":
			return update(event.messageId, (message) => ({ ...message, content: "" }));
		case "TEXT_MESSAGE_CONTENT":
			return update(event.messageId, (message) => ({
				...message,
				content: (message.content ?? "") + event.delta,
			}));
		case "TEXT_MESSAGE_END":
		case "REASONING_MESSAGE_END":
			return { ...state, completed: new Set([...state.completed, event.messageId]) };
		case "REASONING_MESSAGE_START":
			return {
				...state,
				messages: [...state.messages, { id: event.messageId, role: "reasoning", content: "" }],
			};
		case "REASONING_MESSAGE_CONTENT":
			return {
				...state,
				messages: state.messages.map((message) =>
					message.id === event.messageId && message.role === "reasoning"
						? { ...message, content: message.content + event.delta }
						: message,
				),
			};
		case "TOOL_CALL_START":
			return update(event.parentMessageId ?? `tools-${runId}-${event.toolCallId}`, (message) => ({
				...message,
				toolCalls: [
					...(message.toolCalls ?? []),
					{
						id: event.toolCallId,
						type: "function",
						function: { name: event.toolCallName, arguments: "" },
					},
				],
			}));
		case "TOOL_CALL_ARGS":
			return {
				...state,
				messages: state.messages.map((message) =>
					message.role === "assistant" && message.toolCalls
						? {
								...message,
								toolCalls: message.toolCalls.map((call) =>
									call.id === event.toolCallId
										? {
												...call,
												function: {
													...call.function,
													arguments: call.function.arguments + event.delta,
												},
											}
										: call,
								),
							}
						: message,
				),
			};
		case "TOOL_CALL_END":
			return { ...state, completed: new Set([...state.completed, event.toolCallId]) };
		case "TOOL_CALL_RESULT":
			return {
				...state,
				messages: [
					...state.messages,
					{
						id: event.messageId,
						role: "tool",
						toolCallId: event.toolCallId,
						content: event.content,
						...(event.metadata ? { metadata: event.metadata } : {}),
					},
				],
			};
		case "RUN_ERROR":
			return { ...state, status: "error", error: event.message };
		case "RUN_FINISHED":
			return { ...state, status: state.error ? "error" : "ready" };
		default:
			return state;
	}
}
class StudioChatError extends Schema.TaggedError<
	StudioChatError,
	{ readonly brand: unique symbol }
>()("StudioChatError", { message: Schema.String }) {}
/**
 * One conversation per page, kept alive so it survives client navigation to
 * Projects or an artifact and back; a reload starts a new one.
 */
const chatRuntime = Atom.runtime(FetchHttpClient.layer);
const state = Atom.make(emptyChat).pipe(Atom.keepAlive);
const busy = (status: ChatStatus) => status === "submitted" || status === "streaming";
/** The version the user picked from the conversation, or none to follow the newest. */
const chosenVersion = Atom.make<string | undefined>(undefined).pipe(Atom.keepAlive);
// Derived per state change; tool results and decoded builds are cached by
// identity underneath, so a streamed token does not re-parse earlier diagrams.
const messages = Atom.make((get) => {
	const current = get(state);
	return chatMessageViews(current.messages, current.completed);
});
const build = Atom.make((get) => {
	const { continued, status } = get(state);
	return deriveBuildState({
		messages: get(messages),
		busy: busy(status),
		continued,
		chosen: get(chosenVersion),
	});
});
const send = chatRuntime
	.fn<string | { readonly retry: true }>()((input, get) =>
		Effect.gen(function* () {
			let current = get(state);
			if (current.status === "submitted" || current.status === "streaming") return;
			let text: string;
			let continues = undefined as ReturnType<ContinuedTurns["get"]>;
			if (typeof input === "string") {
				text = input;
				const drawing = get(build);
				if (drawing.shown && drawing.shown !== drawing.current)
					continues = { turn: drawing.shown.turn, drawnBy: drawing.shown.id };
			} else {
				const index = current.messages.findLastIndex((message) => message.role === "user");
				const asked = current.messages[index];
				if (!asked) return;
				text = messageText(asked);
				continues = current.continued.get(asked.id);
				current = { ...current, messages: current.messages.slice(0, index) };
			}
			const runId = crypto.randomUUID();
			const turn = crypto.randomUUID();
			const messages = [...current.messages, { id: turn, role: "user" as const, content: text }];
			const continued = continues
				? new Map([...current.continued, [turn, continues] as const])
				: current.continued;
			get.set(state, { ...current, messages, continued, status: "submitted", error: undefined });
			get.set(chosenVersion, undefined);
			const asked = messagesLeadingTo(conversationTurns(messages), continued, turn);
			const payload: AgUiSchema.RunAgentInput = {
				threadId: "studio",
				runId,
				tools: [],
				context: [],
				messages: studioChatRequestMessages(asked),
			};
			const request = yield* HttpClientRequest.post("/api/studio/chat").pipe(
				HttpClientRequest.schemaBodyJson(AgUiSchema.RunAgentInput)(payload),
			);
			const client = yield* HttpClient.HttpClient;
			const response = yield* client.execute(request);
			if (response.status !== 200) {
				const message =
					response.status === 404
						? "Studio has changed. Reload this page and try again."
						: yield* response.text;
				return yield* new StudioChatError({ message });
			}
			if (!response.headers["content-type"]?.startsWith("text/event-stream"))
				return yield* new StudioChatError({
					message: "Studio has changed. Reload this page and try again.",
				});
			let ended = false;
			yield* response.stream.pipe(
				Stream.decodeText(),
				Stream.pipeThroughChannel(Sse.decodeDataSchema(AgUiSchema.Event)),
				Stream.runForEach(({ data: event }) =>
					Effect.gen(function* () {
						if (ended)
							return yield* new StudioChatError({
								message: "Sketchi sent an invalid response. Try again.",
							});
						if (
							(event.type === "RUN_STARTED" || event.type === "RUN_FINISHED") &&
							event.runId !== runId
						)
							return yield* new StudioChatError({
								message: "Sketchi sent an invalid response. Try again.",
							});
						if (event.type === "RUN_FINISHED" || event.type === "RUN_ERROR") ended = true;
						get.set(state, applyChatEvent(get(state), event, runId));
					}),
				),
			);
			if (!ended)
				return yield* new StudioChatError({
					message: "The connection ended before Sketchi finished. Try again.",
				});
		}).pipe(
			Effect.catchCauseIf(
				(cause) => !Cause.hasInterrupts(cause),
				(cause) =>
					Effect.sync(() => {
						const error = Cause.squash(cause);
						get.set(state, {
							...get(state),
							status: "error",
							error: Schema.is(StudioChatError)(error)
								? error.message
								: "Sketchi couldn’t finish that request. Try again.",
						});
					}),
			),
			Effect.ensuring(
				Effect.sync(() => {
					const current = get(state);
					if (current.status !== "error") get.set(state, { ...current, status: "ready" });
				}),
			),
		),
	)
	.pipe(Atom.keepAlive);
const stop = Atom.writable(
	() => undefined,
	(context, _value: void) => {
		context.set(send, Atom.Interrupt);
		const current = context.get(state);
		context.set(state, { ...current, status: "ready" });
	},
);
export function useStudioChat() {
	const { continued, error, status } = useAtomValue(state);
	return {
		continued,
		build: useAtomValue(build),
		busy: busy(status),
		error,
		messages: useAtomValue(messages),
		showVersion: useAtomSet(chosenVersion),
		status,
		stop: useAtomSet(stop),
		submit: useAtomSet(send),
	};
}
