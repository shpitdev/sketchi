import { Html } from "effect/ui/html";

import { PreviewToggle } from "../../components/drawing-toggles";
import { SvgIcon } from "../../components/svg-icon";
import { CatalogMessage, type CatalogModel } from "./catalog-model";
import type { CatalogResults } from "./catalog-results";
import { CollectionFilter } from "./collection-filter";
import { iconResultId } from "./icon-card";

export const SEARCH_FIELD_ID = "icon-search";
export const SearchField = Html.ref("IconSearch", "input");

export const CatalogToolbar = (
	h: Html.H<CatalogMessage>,
	model: CatalogModel,
	{ activeIndex, collectionOptions, results }: CatalogResults,
) => {
	const activeIcon = results[activeIndex];
	return h.div.class("icons-toolbar").children(
		h.h2.class("icons-title").children("Icons"),
		h.div.class("icons-search").children(
			SvgIcon(h, "search", "icons-search__icon"),
			h.input
				.id(SEARCH_FIELD_ID)
				.ref(SearchField)
				.attrs({
					"aria-activedescendant": activeIcon && iconResultId(activeIcon.slug),
					"aria-controls": "icon-results",
					"aria-label": "Search icons",
					autocomplete: "off",
					enterkeyhint: "search",
					placeholder: "Search icons",
					spellcheck: "false",
					type: "search",
				})
				.value(model.query)
				.on("focus", CatalogMessage.FocusedSearch())
				.on("input", ({ value }) => CatalogMessage.ChangedQuery({ query: value })),
			model.query
				? h.button
						.class("icons-search__clear")
						.attrs({ "aria-label": "Clear search", title: "Clear search", type: "button" })
						.on("click", CatalogMessage.ClickedClearQuery())
						.children(SvgIcon(h, "x"))
				: h.kbd.class("icons-search__key").attr("aria-hidden", "true").children("/"),
		),
		CollectionFilter(h, model, collectionOptions),
		PreviewToggle(h, {}),
	);
};
