import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { PageRoute } from "@/app/page-route";
import { HeaderLink, StudioHeader } from "@/components/studio-header";
import { SvgIcon } from "@/components/svg-icon";
import { Composer } from "./composer";
import { Conversation, ConversationMessage } from "./conversation";
import { ConversationLog } from "./conversation-log";
import { DrawingSheet } from "./drawing-sheet";
import { Starters } from "./starters";

const MobilePanel = Schema.Literals(["chat", "diagram"]);

const PlaygroundMessage = UiSchema.TaggedEnum({
	ClickedPanel: { panel: MobilePanel },
	ClickedRetry: {},
	ClickedShowCurrent: {},
	ClickedStop: {},
	PickedStarter: { prompt: Schema.String },
	PickedVersion: { id: Schema.String },
});

export const PlaygroundPage = Html.component({
	name: "PlaygroundPage",
	/** On a phone, the conversation and the drawing take turns on the screen. */
	model: Schema.Struct({ mobilePanel: MobilePanel }),
	message: PlaygroundMessage,
	reads: { conversation: Conversation },
}).make({
	init: () => ({ mobilePanel: "chat" as const }),
	update: {
		ClickedPanel: (_, { panel }) => ({ mobilePanel: panel }),
		ClickedRetry: ($) => $.send(Conversation, ConversationMessage.AskedAgain()),
		ClickedShowCurrent: ($) => $.send(Conversation, ConversationMessage.ChoseVersion({ id: null })),
		ClickedStop: ($) => $.send(Conversation, ConversationMessage.Stopped()),
		PickedStarter: ($, { prompt }) =>
			$.send(Conversation, ConversationMessage.Asked({ text: prompt })),
		PickedVersion: ($, { id }) => {
			const isCurrent = id === $.reads.conversation.build.current?.id;
			return $.set({ mobilePanel: "diagram" }).send(
				Conversation,
				ConversationMessage.ChoseVersion({ id: isCurrent ? null : id }),
			);
		},
	},
	view: (h, { mobilePanel }) => {
		const { build, error, isBusy, messages } = h.reads.conversation;
		const isEmpty = messages.length === 0;
		return h.main
			.class("studio", isEmpty ? "studio--empty" : "studio--build")
			.attr("data-mobile-panel", mobilePanel)
			.children(
				StudioHeader(h, {
					isRuled: false,
					route: [HeaderLink(h, PageRoute.Projects.href(), "Projects")],
				}),
				!isEmpty &&
					h.div
						.class("studio__view-switch")
						.attrs({ "aria-label": "Workspace view", role: "group" })
						.children(
							h.button
								.attrs({
									"aria-controls": "playground-conversation",
									"aria-pressed": `${mobilePanel === "chat"}`,
									type: "button",
								})
								.on("click", PlaygroundMessage.ClickedPanel({ panel: "chat" }))
								.children(SvgIcon(h, "message-square"), "Conversation"),
							h.button
								.attrs({
									"aria-controls": "playground-diagram",
									"aria-pressed": `${mobilePanel === "diagram"}`,
									type: "button",
								})
								.on("click", PlaygroundMessage.ClickedPanel({ panel: "diagram" }))
								.children(
									SvgIcon(h, "panels-top-left"),
									"Diagram",
									build.shown &&
										h.span
											.class("studio__ready-dot")
											.children(h.span.class("sr-only").children("Ready")),
								),
						),
				// Keyed, so the composer keeps its focus as the first prompt changes what is around it.
				h.div
					.class("studio__body")
					.key("body")
					.children(
						DrawingSheet(h, {
							build,
							isBusy,
							onShowCurrent: PlaygroundMessage.ClickedShowCurrent(),
							onStop: PlaygroundMessage.ClickedStop(),
						}),
						h.section
							.id("playground-conversation")
							.class("studio__chat", isEmpty && "sk-paper")
							.attr("aria-label", "Conversation")
							.children(
								isEmpty
									? h.h1.class("studio__intro").children("What should we draw?")
									: ConversationLog(h, {
											onEmit: {
												PickedVersion: ({ id }) => PlaygroundMessage.PickedVersion({ id }),
											},
										}),
								h.div
									.class(error !== null && "studio__error")
									.children(
										h.p.attrs({ "aria-atomic": "true", role: "alert" }).children(error),
										error !== null &&
											h.button
												.class("studio__button studio__button--outline")
												.attr("type", "button")
												.on("click", PlaygroundMessage.ClickedRetry())
												.children("Try again"),
									),
								Composer(h, { key: "composer" }),
								isEmpty &&
									Starters(h, {
										onPick: (prompt) => PlaygroundMessage.PickedStarter({ prompt }),
									}),
							),
					),
			);
	},
});
