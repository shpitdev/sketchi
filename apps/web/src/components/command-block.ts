import type { Html } from "effect/ui/html";

/** A command to paste, so `value` must run as it is; `prose` wraps instead of scrolling. */
export const CommandBlock = (
	h: Html.H<never>,
	label: string,
	value: string,
	kind: "code" | "prose" = "code",
) =>
	h.div
		.class("command-block")
		.attr("data-kind", kind)
		.children(
			h.pre
				.class("command-block__code")
				.attrs({ "aria-label": label, tabindex: "0" })
				.children(h.code.children(value)),
			h.button
				.class("button button--code")
				.attrs({ "aria-label": `Copy ${label}`, "data-tooltip": "Copy", type: "button" })
				.children(h.span.class("icon")),
		);
