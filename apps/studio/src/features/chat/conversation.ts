// @effect-diagnostics cryptoRandomUUID:off -- The browser assigns correlation and message IDs in the existing chat wire format.
import { Cause, Effect, Schema, Stream } from "effect";
import { AgUiSchema } from "effect/ai";
import { HttpClient } from "effect/http";
import { Command, Component, UiSchema } from "effect/ui";

import { deriveBuildState } from "./build-result";
import { replyEvents, StudioChatError } from "./chat-client";
import { chatMessageViews } from "./chat-message";
import { conversationTurns, messagesLeadingTo } from "./conversation-turns";
import { messageText, studioChatRequestMessages } from "./studio-chat-request";

const Messages = Schema.Array(AgUiSchema.Message);
const ContinuedTurn = Schema.Struct({ turn: Schema.String, drawnBy: Schema.String });
const Continued = Schema.ReadonlyMap(Schema.String, ContinuedTurn);

const ConversationModel = Schema.Struct({
	/** The version the user picked from the conversation, or none to follow the newest. */
	chosenVersion: Schema.NullOr(Schema.String),
	/** Ids of the messages and tool calls that have arrived whole. */
	completed: Schema.ReadonlySet(Schema.String),
	continued: Continued,
	error: Schema.NullOr(Schema.String),
	messages: Messages,
	status: Schema.Literals(["ready", "submitted", "streaming", "error"]),
});
type ConversationModel = typeof ConversationModel.Type;

export const ConversationMessage = UiSchema.TaggedEnum({
	Asked: { text: Schema.String },
	AskedAgain: {},
	ChoseVersion: { id: Schema.NullOr(Schema.String) },
	Stopped: {},
	StartedTurn: { continued: Continued, messages: Messages },
	ReceivedEvent: { event: AgUiSchema.Event, runId: Schema.String },
	LostReply: { message: Schema.String },
});

const isBusy = ({ status }: ConversationModel) => status === "submitted" || status === "streaming";

function afterEvent(
	state: ConversationModel,
	event: AgUiSchema.Event,
	runId: string,
): ConversationModel {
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
			return { ...state, status: state.error === null ? "ready" : "error" };
		default:
			return state;
	}
}

// Derived again for every event. Tool results and decoded builds are cached by identity
// underneath, so a streamed token does not re-parse earlier diagrams.
function shownConversation(model: ConversationModel) {
	const messages = chatMessageViews(model.messages, model.completed);
	return {
		build: deriveBuildState({
			busy: isBusy(model),
			chosen: model.chosenVersion ?? undefined,
			continued: model.continued,
			messages,
		}),
		continued: model.continued,
		error: model.error,
		isBusy: isBusy(model),
		messages,
		status: model.status,
	};
}

export class AskSketchi extends Command.Service<AskSketchi>()("studio/AskSketchi", {
	args: {
		continued: Continued,
		/** The drawing to change, when it is not the newest one. */
		continues: Schema.NullOr(ContinuedTurn),
		earlier: Messages,
		text: Schema.String,
	},
	mode: "switch",
	stream: true,
	success: ConversationMessage,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			HttpClient.HttpClient,
			(client) =>
				({ continued: known, continues, earlier, text }) =>
					Stream.suspend(() => {
						const runId = crypto.randomUUID();
						const turn = crypto.randomUUID();
						const messages = [...earlier, { id: turn, role: "user" as const, content: text }];
						const continued = continues ? new Map(known).set(turn, continues) : known;
						const asked = messagesLeadingTo(conversationTurns(messages), continued, turn);
						const reply = replyEvents({
							threadId: "studio",
							runId,
							tools: [],
							context: [],
							messages: studioChatRequestMessages(asked),
						});
						return Stream.concat(
							Stream.succeed(ConversationMessage.StartedTurn({ continued, messages })),
							Stream.map(reply, (event) => ConversationMessage.ReceivedEvent({ event, runId })),
						);
					}).pipe(
						Stream.catchCause((cause) => {
							if (Cause.hasInterrupts(cause)) return Stream.fromEffect(Effect.interrupt);
							const error = Cause.squash(cause);
							const message = Schema.is(StudioChatError)(error)
								? error.message
								: "Sketchi couldn’t finish that request. Try again.";
							return Stream.succeed(ConversationMessage.LostReply({ message }));
						}),
						Stream.provideService(HttpClient.HttpClient, client),
					),
		),
	);
}

/** One conversation for the whole visit: a reply goes on while another page is open. */
export const Conversation = Component.define({
	name: "Conversation",
	model: ConversationModel,
	message: ConversationMessage,
	shares: {
		value: ({ model }) => shownConversation(model),
		receives: ["Asked", "AskedAgain", "ChoseVersion", "Stopped"],
	},
	restore: false,
}).make({
	init: () => ({
		chosenVersion: null,
		completed: new Set<string>(),
		continued: new Map(),
		error: null,
		messages: [],
		status: "ready" as const,
	}),
	update: {
		Asked: ($, message) => {
			const text = message.text.trim();
			if (text === "" || isBusy($.model)) return $.model;
			const { current, shown } = shownConversation($.model).build;
			const continues = shown && shown !== current ? { turn: shown.turn, drawnBy: shown.id } : null;
			const { continued, messages: earlier } = $.model;
			return $.run(AskSketchi.make({ continued, continues, earlier, text }));
		},
		AskedAgain: ($) => {
			const { continued, messages } = $.model;
			const index = messages.findLastIndex(({ role }) => role === "user");
			const asked = messages[index];
			if (isBusy($.model) || !asked) return $.model;
			const continues = continued.get(asked.id) ?? null;
			const earlier = messages.slice(0, index);
			return $.run(AskSketchi.make({ continued, continues, earlier, text: messageText(asked) }));
		},
		ChoseVersion: ($, { id }) => $.evolve({ chosenVersion: id }),
		Stopped: ($) => $.evolve({ status: "ready" }).run(Command.interrupt(AskSketchi)),
		StartedTurn: ($, { continued, messages }) =>
			$.evolve({ chosenVersion: null, continued, error: null, messages, status: "submitted" }),
		ReceivedEvent: ($, { event, runId }) => afterEvent($.model, event, runId),
		LostReply: ($, { message }) => $.evolve({ error: message, status: "error" }),
	},
});
