import { Effect } from "effect";
import { Component } from "effect/ui";
import type { Html } from "effect/ui/html";

const LoadedMarkdown = Component.lazy("ReplyMarkdown", () =>
	import("./reply-markdown").then((module) => module.ReplyMarkdown),
);

export const preloadMarkdown = Effect.ignore(Effect.tryPromise(() => LoadedMarkdown.preload()));

/** What the model wrote, as plain text until its formatting can be shown. */
export const ReplyText = <M>(
	h: Html.H<M>,
	{ key, text }: { readonly key?: string; readonly text: string },
) =>
	LoadedMarkdown(h, {
		key,
		props: { text },
		fallback: () => h.div.class("studio__markdown").children(h.p(text)),
	});
