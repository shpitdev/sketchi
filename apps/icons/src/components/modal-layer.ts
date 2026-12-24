import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

/**
 * A modal over the whole page that closes on Escape and outside its content. Keep it in the view
 * while closed: the browser hands focus back to the control that opened it as the dialog closes.
 */
export const ModalLayer = <M, const C extends View.Children<M>>(
	h: Html.H<M>,
	{
		content,
		label,
		onClose,
	}: {
		/** `null` while closed. */
		readonly content: C | null;
		readonly label: string | undefined;
		readonly onClose: M;
	},
) =>
	h.dialog
		.class("modal-layer")
		.attr("aria-label", label)
		.modal(content !== null)
		.on("cancel", onClose)
		.on("close", onClose)
		.children(
			content !== null &&
				h.button
					.class("modal-layer__scrim")
					.attrs({ "aria-label": "Close", tabindex: "-1", type: "button" })
					.on("click", onClose),
			content,
		);
