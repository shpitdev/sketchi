import type { Html } from "effect/ui/html";

import { SvgIcon } from "../../components/svg-icon";
import { CatalogMessage, type CatalogModel } from "./catalog-model";
import type { CatalogResults } from "./catalog-results";
import { SELECTION_LIMIT } from "./selection";

export const SelectionBar = (
	h: Html.H<CatalogMessage>,
	{ selectionExport }: CatalogModel,
	{ capacityLeft, selectedCount, selectedInResults }: CatalogResults,
) => {
	const hiddenCount = selectedCount - selectedInResults;
	const isBusy = selectionExport !== null;
	const progress = selectionExport && `${selectionExport.doneCount}/${selectionExport.totalCount}`;
	return h.section
		.class("selection-bar")
		.attr("aria-label", "Selected icons")
		.children(
			h.p
				.class("selection-bar__count")
				.children(
					h.strong(`${selectedCount.toLocaleString()} selected`),
					hiddenCount > 0 && h.span(`${hiddenCount.toLocaleString()} not shown`),
					capacityLeft === 0 && h.span(`Limit ${SELECTION_LIMIT.toLocaleString()}`),
				),
			h.div.class("selection-bar__actions").children(
				h.button
					.attr("type", "button")
					.disabled(isBusy)
					.on("click", CatalogMessage.ClickedSelectionAction({ action: "copy" }))
					.children(
						SvgIcon(h, "copy"),
						selectionExport?.action === "copy" ? `Copying ${progress}` : "Copy SVGs",
					),
				h.button
					.class("is-primary")
					.attr("type", "button")
					.disabled(isBusy)
					.on("click", CatalogMessage.ClickedSelectionAction({ action: "zip" }))
					.children(
						SvgIcon(h, "download"),
						selectionExport?.action === "zip" ? `Zipping ${progress}` : "Download zip",
					),
				h.button
					.class("selection-bar__clear")
					.attrs({ "aria-label": "Clear selection", title: "Clear selection", type: "button" })
					.disabled(isBusy)
					.on("click", CatalogMessage.ClickedClearSelection())
					.children(SvgIcon(h, "x")),
			),
		);
};
