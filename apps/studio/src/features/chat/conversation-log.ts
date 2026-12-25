import { Effect, Schema } from "effect";
import { Component, Mount, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { preloadCanvas } from "@/components/lazy-drawing-canvas";
import { SvgIcon } from "@/components/svg-icon";
import { isDiagramToolPart, type StudioBuildState } from "./build-result";
import type { ChatMessage } from "./chat-message";
import { Conversation } from "./conversation";
import { conversationTurns, turnsLeadingTo } from "./conversation-turns";
import { DrawingProgress, FailedDrawingNote } from "./drawing-status";
import { FollowLatest, PlaceInLog } from "./follow-latest";
import { preloadMarkdown, ReplyText } from "./lazy-reply-markdown";
import { Reasoning } from "./reasoning";
import { VersionCard } from "./version-card";

const ConversationLogMessage = UiSchema.TaggedEnum({
	ClickedToLatest: {},
	MovedInLog: { place: PlaceInLog },
	PickedVersion: { id: Schema.String },
});
type ConversationLogMessage = typeof ConversationLogMessage.Type;

const ConversationLogEvents = UiSchema.TaggedEnum({
	PickedVersion: { id: Schema.String },
});

const LoadReplyViews = Mount.make("LoadReplyViews", {}, () =>
	Effect.as(Effect.all([preloadCanvas, preloadMarkdown], { concurrency: 2 }), Component.noop),
);

const textOf = ({ parts }: ChatMessage) =>
	parts
		.map((part) => (part.type === "text" ? part.text : ""))
		.join("")
		.trim();

const isBlankText = ({ parts }: ChatMessage) =>
	parts.every((part) => part.type === "text" && part.text.trim() === "");

const ReplyParts = (
	h: Html.H<ConversationLogMessage>,
	build: StudioBuildState,
	{ id, parts }: ChatMessage,
) =>
	parts.map((part, index) => {
		const key = `${id}-${index}`;
		if (part.type === "text")
			return part.text.trim() !== "" && ReplyText(h, { key, text: part.text });
		if (part.type === "reasoning")
			return (
				part.text.trim() !== "" &&
				Reasoning(h, {
					key,
					props: { isThinking: part.state === "streaming", text: part.text },
				})
			);
		if (!isDiagramToolPart(part)) return false;
		const version = build.versions.get(part.toolCallId);
		if (version) {
			const { changes = [], number, title } = version;
			return VersionCard(h, {
				key,
				props: { changes, isShown: version === build.shown, number, title },
				onEmit: { Picked: () => ConversationLogMessage.PickedVersion({ id: version.id }) },
			});
		}
		const failure = build.failures.get(part.toolCallId);
		if (failure) return FailedDrawingNote(h, failure);
		return (
			part.toolCallId === build.activePart?.toolCallId &&
			build.activeNoun !== undefined &&
			DrawingProgress(h, {
				incomingParts: build.incomingParts,
				isChange: build.isChange,
				noun: build.activeNoun,
			})
		);
	});

/** What was asked and answered, with every version drawn. It scrolls along with a reply. */
export const ConversationLog = Html.component({
	name: "ConversationLog",
	model: PlaceInLog,
	message: ConversationLogMessage,
	events: ConversationLogEvents,
	reads: { conversation: Conversation },
}).make({
	init: () => ({ isFollowing: true, isNearEnd: true }),
	update: {
		ClickedToLatest: ($) => $.evolve({ isFollowing: true }),
		MovedInLog: (_, { place }) => place,
		PickedVersion: ($, { id }) => $.emit(ConversationLogEvents.PickedVersion({ id })),
	},
	view: (h, { isFollowing, isNearEnd }) => {
		const { build, continued, isBusy, messages } = h.reads.conversation;
		const turns = conversationTurns(messages);
		const latest = turns.at(-1);
		const followed = new Set(turnsLeadingTo(turns, continued, latest?.id).map(({ id }) => id));
		const isSilent = isBusy && latest?.messages.slice(1).every(isBlankText) === true;
		return h.div
			.class("studio__conversation")
			.attr("role", "log")
			.onMount(LoadReplyViews())
			.children(
				h.div
					.class("studio__log")
					.onMount(
						FollowLatest({ isFollowing }).pipe(
							Mount.map((place) => ConversationLogMessage.MovedInLog({ place })),
						),
					)
					.children(
						h.div.class("studio__turns").children(
							turns.map(({ id, messages: [asked, ...replies] }) => {
								const from = build.versions.get(continued.get(id)?.drawnBy ?? "");
								return h.div
									.class("studio__turn")
									.key(id)
									.attr("data-set-aside", followed.has(id) ? undefined : "")
									.children(
										asked &&
											h.div
												.class("studio__asked")
												.children(
													from &&
														h.span
															.class("studio__asked-from")
															.children(`From version ${from.number}`),
													textOf(asked),
												),
										replies.length > 0 &&
											h.div
												.class("studio__reply")
												.children(replies.flatMap((message) => ReplyParts(h, build, message))),
									);
							}),
							isSilent &&
								h.div
									.class("studio__reply")
									.children(h.span.class("studio__thinking").children("Sketching…")),
						),
					),
				!isFollowing &&
					!isNearEnd &&
					h.button
						.class("studio__button studio__button--outline studio__to-latest")
						.attrs({ "aria-label": "Scroll to latest message", type: "button" })
						.on("click", ConversationLogMessage.ClickedToLatest())
						.children(SvgIcon(h, "arrow-down")),
			);
	},
});
