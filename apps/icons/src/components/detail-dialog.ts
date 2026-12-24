import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import { ExportToast } from "../features/browser/export-feedback";
import { ModalLayer } from "./modal-layer";
import { SvgIcon } from "./svg-icon";

/** The details drawer of one icon. */
export const DetailDialog = <M, const C extends View.Children<M>>(
	h: Html.H<M>,
	{
		content,
		onClose,
	}: {
		readonly content: {
			readonly body: C;
			readonly name: string;
			readonly subtitle: View.Input<M>;
		} | null;
		readonly onClose: M;
	},
) =>
	ModalLayer(h, {
		content: content && [
			h.div.class("icon-detail").children(
				h.header.class("icon-detail__head").children(
					h.div(
						h.h2(content.name),
						h.p.class("icon-detail__collection").children(content.subtitle),
					),
					h.button
						.class("icon-detail__close")
						.attrs({
							"aria-label": "Close icon details",
							autofocus: "",
							title: "Close",
							type: "button",
						})
						.on("click", onClose)
						.children(SvgIcon(h, "x")),
				),
				content.body,
			),
			ExportToast(h, {}),
		],
		label: content ? `${content.name} details` : undefined,
		onClose,
	});
