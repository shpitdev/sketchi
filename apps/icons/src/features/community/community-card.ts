import type { Html } from "effect/ui/html";

import { DrawnIcon } from "../../components/drawn-icon";
import { SvgIcon } from "../../components/svg-icon";
import type { PreviewMode } from "../browser/drawing-display";
import type { CommunityIconEntry } from "./community-icons";
import { CommunityMessage } from "./community-message";

export const CommunityCard = (
	h: Html.H<CommunityMessage>,
	{ name, recipe, slug }: CommunityIconEntry,
	isCopied: boolean,
	isNamed: boolean,
	preview: PreviewMode,
) => {
	const metaId = `community-meta-${slug.replace("/", "-")}`;
	return h.article
		.key(slug)
		.class("icon-card")
		.children(
			h.button
				.class("icon-card__copy")
				.attrs({
					"aria-describedby": metaId,
					"aria-label": `Copy ${name} for Excalidraw`,
					type: "button",
				})
				.on("click", CommunityMessage.ClickedCopy({ slug }))
				.children(
					h.span
						.class("icon-card__preview")
						.attr("data-preview", preview)
						.children(
							DrawnIcon(h, {
								className: "community-card__drawing",
								name: isNamed ? name : null,
								preview,
								recipe,
							}),
							h.span.class("icon-card__copy-cue").children(isCopied ? "Copied" : "Copy"),
						),
					!isNamed && h.span.class("icon-card__name").children(name),
					h.span.id(metaId).class("icon-card__collection community-card__slug").children(slug),
				),
			h.button
				.class("icon-card__details")
				.attrs({ "aria-label": `View ${name} details`, title: "Details", type: "button" })
				.on("click", CommunityMessage.OpenedDetail({ slug }))
				.children(SvgIcon(h, "info")),
		);
};
