import type { IconRecipe } from "@sketchi/drawing";
import { formatCollectionLabel, type SketchiIcon } from "@sketchi/icon-catalog";
import { Html } from "effect/ui/html";

import { DrawnIcon } from "../../components/drawn-icon";
import { IconMark } from "../../components/icon-mark";
import { SvgIcon } from "../../components/svg-icon";
import type { PreviewMode } from "../browser/drawing-display";
import { CatalogMessage } from "./catalog-model";

export const CopyButtons = Html.ref("IconCopyButton", "button");

export type CopyState = "copied" | "copying" | "idle";

export const iconResultId = (slug: string) => `icon-result-${slug}`;

/** Pass it to `h.lazy`, so a keystroke or a tick rebuilds only the cards it changes. */
export const IconCard = (
	h: Html.H<CatalogMessage>,
	icon: SketchiIcon,
	drawing: IconRecipe | undefined,
	copyState: CopyState,
	isActive: boolean,
	isSelected: boolean,
	isNamed: boolean,
	preview: PreviewMode,
) => {
	const { name, slug } = icon;
	const drawnName = drawing && isNamed ? name : null;
	const idleCue = drawing ? "Copy" : "Copy SVG";
	return h.article
		.key(slug)
		.class("icon-card")
		.attrs({ "data-active": `${isActive}`, "data-selected": `${isSelected}` })
		.children(
			h.button
				.id(iconResultId(slug))
				.ref(CopyButtons.at(slug))
				.class("icon-card__copy")
				.attrs({
					"aria-describedby": `icon-meta-${slug}`,
					"aria-label": drawing ? `Copy ${name} for Excalidraw` : `Copy ${name} SVG`,
					type: "button",
				})
				.on("click", CatalogMessage.ClickedCopy({ slug }))
				.children(
					h.span
						.class("icon-card__preview")
						.attr("data-preview", preview)
						.children(
							drawing
								? DrawnIcon(h, {
										className: "icon-card__drawing",
										name: drawnName,
										preview,
										recipe: drawing,
									})
								: IconMark(h, { icon, isLazy: true, preview }),
							h.span
								.class("icon-card__copy-cue")
								.children({ copied: "Copied", copying: "Copying", idle: idleCue }[copyState]),
						),
					drawnName === null && h.span.class("icon-card__name").children(name),
					h.span
						.id(`icon-meta-${slug}`)
						.class("icon-card__collection")
						.children(formatCollectionLabel(icon.collection)),
				),
			h.label
				.class("icon-card__check")
				.attr("title", isSelected ? "Selected" : "Select")
				.children(
					h.input
						.attrs({ "aria-label": `Select ${name}`, type: "checkbox" })
						.checked(isSelected)
						.on("change", CatalogMessage.ToggledSelected({ slug })),
					h.span.class("icon-card__box").attr("aria-hidden", "true").children(SvgIcon(h, "check")),
				),
			h.button
				.class("icon-card__details")
				.attrs({ "aria-label": `View ${name} details`, title: "Details", type: "button" })
				.on("click", CatalogMessage.OpenedDetail({ slug }))
				.children(SvgIcon(h, "info")),
		);
};
