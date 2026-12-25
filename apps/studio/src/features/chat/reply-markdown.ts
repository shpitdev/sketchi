import { Effect, Option, Record, Schema } from "effect";
import { Component, Mount } from "effect/ui";
import { Html, Markdown } from "effect/ui/html";

import { parseChatMarkdown } from "./chat-markdown";
import { codeActions, connectMarkdownActions, tableActions } from "./markdown-actions";

const ConnectActions = Mount.make("ConnectActions", {}, (reply: HTMLElement) =>
	Effect.acquireRelease(
		Effect.sync(() => connectMarkdownActions(reply)),
		(disconnect) => Effect.sync(disconnect),
	).pipe(Effect.as(Component.noop)),
);

const Actions = <M>(h: Html.H<M>, labels: Readonly<Record<string, string>>) =>
	Record.toEntries(labels).map(([action, label]) =>
		h.button.attrs({ "aria-label": label, "data-action": action, title: label, type: "button" }),
	);

/** Written by the model, so its links open beside the conversation. */
export const ReplyMarkdown = Html.component({
	name: "ReplyMarkdown",
	props: Schema.Struct({ text: Schema.String }),
	model: Schema.Null,
	message: Schema.Never,
}).make({
	init: () => null,
	update: ($) => $.model,
	view: (h) =>
		Markdown.view(h, parseChatMarkdown(h.props.text), {
			views: {
				CodeBlock: (h, block) =>
					h.div
						.class("studio__code")
						.children(
							h.span(Option.getOrElse(block.language, () => "")),
							Actions(h, codeActions),
							h.pre(h.code(block.value)),
						),
				Link: (h, { title, url }, content) =>
					h.a
						.attrs({
							href: url,
							rel: "noreferrer",
							target: "_blank",
							title: Option.getOrUndefined(title),
						})
						.children(content),
				ListItem: (h, { checked }, blocks) =>
					h.li.children(
						Option.isSome(checked) &&
							h.input
								.attrs({ "aria-label": checked.value ? "Done" : "To do", type: "checkbox" })
								.disabled(true)
								.checked(checked.value),
						blocks,
					),
				Table: (h, table, head, rows) =>
					h.div
						.class("studio__table")
						.children(
							Actions(h, tableActions),
							h.div(Markdown.defaultViews.Table(h, table, head, rows)),
						),
			},
		})
			.class("studio__markdown")
			.onMount(ConnectActions()),
});
