import { Schema } from "effect";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { ModalLayer } from "../../components/modal-layer";
import { SvgIcon } from "../../components/svg-icon";
import { RefetchPackShelf } from "./published-packs";

const PublishPackForm = Component.lazy("PublishPackForm", () =>
	import("./publish-pack-form").then((module) => module.PublishPackForm),
);

const PublishPackButtonMessage = UiSchema.TaggedEnum({
	ClickedPublish: {},
	ClosedDialog: {},
	PublishedPack: {},
});

export const PublishPackButton = Html.component({
	name: "PublishPackButton",
	props: Schema.Struct({
		describedBy: Schema.String,
		iconCount: Schema.Number,
		packId: Schema.String,
	}),
	model: Schema.Struct({ isOpen: Schema.Boolean, isPublished: Schema.Boolean }),
	message: PublishPackButtonMessage,
	restore: false,
}).make({
	init: () => ({ isOpen: false, isPublished: false }),
	update: {
		ClickedPublish: ($) => $.evolve({ isOpen: true }),
		PublishedPack: ($) => $.evolve({ isPublished: true }),
		// A published pack's button leaves the page, and would take its open dialog along.
		ClosedDialog: ($) => {
			const closed = $.evolve({ isOpen: false });
			return $.model.isOpen && $.model.isPublished ? closed.run(RefetchPackShelf.make()) : closed;
		},
	},
	view: (h, { isOpen }) => {
		const { describedBy, iconCount, packId } = h.props;
		return h.div.class("pack-actions__publish").children(
			h.button
				.attrs({ "aria-describedby": describedBy, type: "button" })
				.on("click", PublishPackButtonMessage.ClickedPublish())
				.children(SvgIcon(h, "upload"), h.span("Publish to Excalidraw")),
			ModalLayer(h, {
				content: isOpen
					? [
							h.div.class("publish-dialog").children(
								h.h2.class("publish-dialog__title").children("Publish to Excalidraw"),
								PublishPackForm(h, {
									props: { iconCount, packId },
									onEmit: { Published: () => PublishPackButtonMessage.PublishedPack() },
								}),
								h.button
									.class("publish-dialog__close")
									.attrs({ "aria-label": "Close", type: "button" })
									.on("click", PublishPackButtonMessage.ClosedDialog())
									.children(SvgIcon(h, "x")),
							),
						]
					: null,
				label: "Publish to Excalidraw",
				onClose: PublishPackButtonMessage.ClosedDialog(),
			}),
		);
	},
});
