import type { Html } from "effect/ui/html";

export const LoadingTiles = <M>(h: Html.H<M>) =>
	h.section
		.class("icons-loading")
		.attrs({ "aria-label": "Loading icons", role: "status" })
		.children(
			Array.from({ length: 12 }, () => h.span.class("icons-loading__tile")),
			h.span.class("sr-only").children("Loading icons"),
		);

export const LoadFailure = <M>(
	h: Html.H<M>,
	{
		message,
		onRetry,
		title,
	}: { readonly message: string; readonly onRetry: M; readonly title: string },
) =>
	h.section
		.class("icons-state")
		.attr("role", "alert")
		.children(
			h.h2(title),
			h.p(message),
			h.button.attr("type", "button").on("click", onRetry).children("Try again"),
		);
