import { Effect, Schema } from "effect";
import { Command, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { SvgIcon } from "@/components/svg-icon";
import { Conversation, ConversationMessage } from "./conversation";

const ComposerMessage = UiSchema.TaggedEnum({
	BecameLive: {},
	SubmittedDraft: {},
	TypedDraft: { text: Schema.String },
});

// Commands run in the browser only. Until this one has, sending the form would load a new page.
const ReportLive = Command.make("ReportLive", {}, () =>
	Effect.succeed(ComposerMessage.BecameLive()),
);

const STATUS_ICONS = {
	error: "corner-down-left",
	ready: "corner-down-left",
	streaming: "square",
	submitted: "loader",
} as const;

export const Composer = Html.component({
	name: "Composer",
	model: Schema.Struct({ draft: Schema.String, isLive: Schema.Boolean }),
	message: ComposerMessage,
	reads: { conversation: Conversation },
}).make({
	init: ($) => $.set({ draft: "", isLive: false }).run(ReportLive.make()),
	update: {
		BecameLive: ($) => $.evolve({ isLive: true }),
		SubmittedDraft: ($) =>
			$.evolve({ draft: "" }).send(
				Conversation,
				$.reads.conversation.isBusy
					? ConversationMessage.Stopped()
					: ConversationMessage.Asked({ text: $.model.draft }),
			),
		TypedDraft: ($, { text }) => $.evolve({ draft: text }),
	},
	view: (h, { draft, isLive }) => {
		const { build, isBusy, status } = h.reads.conversation;
		return (
			h.form
				.class("studio__composer")
				// A file dropped here by mistake would open in place of the conversation.
				.dropTarget({ accepts: ["Files"] })
				.on("drop", () => undefined)
				.on("submit", ComposerMessage.SubmittedDraft())
				.children(
					h.div.class("studio__composer-field").children(
						h.label
							.class("sr-only")
							.attr("for", "playground-composer")
							.children("Describe your diagram"),
						h.textarea
							.id("playground-composer")
							.attrs({
								name: "message",
								placeholder: build.shown
									? "Ask for changes to the sketch…"
									: "Describe a system or flow…",
							})
							.value(draft)
							.on("input", ({ value }) => ComposerMessage.TypedDraft({ text: value }))
							.on(
								"keydown",
								({ composing, key, shift }) =>
									key === "Enter" && !shift && !composing
										? ComposerMessage.SubmittedDraft()
										: undefined,
								{ preventDefault: true },
							),
						h.button
							.class(
								"studio__button studio__button--primary studio__send",
								status === "submitted" && "studio__send--waiting",
							)
							.attrs({ "aria-label": isBusy ? "Stop" : "Send", type: "submit" })
							.disabled(!isLive)
							.children(SvgIcon(h, STATUS_ICONS[status])),
					),
				)
		);
	},
});
