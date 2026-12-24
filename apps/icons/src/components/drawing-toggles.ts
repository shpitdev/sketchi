import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import {
	DrawingDisplay,
	DrawingDisplayMessage,
	PreviewMode,
} from "../features/browser/drawing-display";
import { SvgIcon } from "./svg-icon";

const PREVIEWS = [
	{ icon: "sun", label: "Light preview", preview: "light" },
	{ icon: "moon", label: "Dark preview", preview: "dark" },
] as const;

const PreviewToggleMessage = UiSchema.TaggedEnum({ ClickedPreview: { preview: PreviewMode } });

export const PreviewToggle = Html.component({
	name: "PreviewToggle",
	model: Schema.Null,
	message: PreviewToggleMessage,
	reads: { display: DrawingDisplay },
}).make({
	init: () => null,
	update: ($, { preview }) =>
		$.send(DrawingDisplay, DrawingDisplayMessage.ChosePreview({ preview })),
	view: (h) =>
		h.div
			.class("preview-toggle")
			.attrs({ "aria-label": "Preview background", role: "group" })
			.children(
				PREVIEWS.map(({ icon, label, preview }) =>
					h.button
						.key(preview)
						.attrs({
							"aria-label": label,
							"aria-pressed": `${h.reads.display.preview === preview}`,
							title: label,
							type: "button",
						})
						.on("click", PreviewToggleMessage.ClickedPreview({ preview }))
						.children(SvgIcon(h, icon)),
				),
			),
});

const NamesToggleMessage = UiSchema.TaggedEnum({ ClickedNames: {} });

export const NamesToggle = Html.component({
	name: "NamesToggle",
	model: Schema.Null,
	message: NamesToggleMessage,
	reads: { display: DrawingDisplay },
}).make({
	init: () => null,
	update: ($) => $.send(DrawingDisplay, DrawingDisplayMessage.ToggledNames()),
	view: (h) =>
		h.button
			.class("names-toggle")
			.attrs({ "aria-pressed": `${h.reads.display.isNamed}`, type: "button" })
			.on("click", NamesToggleMessage.ClickedNames())
			.children(SvgIcon(h, "case-sensitive"), h.span("Names")),
});
