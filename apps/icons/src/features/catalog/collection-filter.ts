import { formatCollectionLabel } from "@sketchi/icon-catalog";
import type { Html } from "effect/ui/html";
import { Menu } from "effect/ui/kit";

import { SvgIcon } from "../../components/svg-icon";
import { CatalogMessage, type CatalogModel } from "./catalog-model";
import type { CollectionOption } from "./catalog-results";

const ALL_COLLECTIONS = "All collections";
const ALL_VALUE = "";

function collectionSummary(collections: ReadonlySet<string>): string {
	const [only] = collections;
	if (!only) return ALL_COLLECTIONS;
	if (collections.size === 1) return formatCollectionLabel(only);
	return `${collections.size} collections`;
}

export const CollectionFilter = (
	h: Html.H<CatalogMessage>,
	{ collections, isMenuOpen }: CatalogModel,
	options: readonly CollectionOption[],
) => {
	const summary = collectionSummary(collections);
	return Menu(h, {
		props: {
			align: "end",
			items: [
				{ disabled: collections.size === 0, label: ALL_COLLECTIONS, value: ALL_VALUE },
				...options.map(({ id, label }) => ({ checked: collections.has(id), label, value: id })),
			],
			modal: false,
			open: isMenuOpen,
			sideOffset: 4,
		},
		onEmit: {
			Highlighted: () => undefined,
			Picked: ({ value }) =>
				value === ALL_VALUE
					? CatalogMessage.ClickedAllCollections()
					: CatalogMessage.ToggledCollection({ collection: value }),
			RequestedClose: () => CatalogMessage.RequestedMenuClose(),
			RequestedOpen: () => CatalogMessage.RequestedMenuOpen(),
			RequestedQuery: () => undefined,
			Settled: () => undefined,
		},
		view: (menu) =>
			h.div.class("collection-filter__anchor").children(
				menu
					.trigger({ element: h.button.class("collection-filter") })
					.attrs({
						"aria-label": `Collections: ${summary}`,
						"data-filtered": `${collections.size > 0}`,
						type: "button",
					})
					.children(
						h.span.class("collection-filter__summary").children(summary),
						SvgIcon(h, "chevron-down"),
					),
				menu.positioner(h.div.class("icons-menu-positioner")).children(
					menu.popup(h.div.class("icons-menu")).children(
						menu
							.item({ element: h.div.class("icons-menu__item"), value: ALL_VALUE })
							.children(ALL_COLLECTIONS),
						menu.separator(h.div.class("icons-menu__separator")),
						options.map(({ count, id, label }) =>
							menu
								.checkboxItem({ element: h.div.class("icons-menu__item"), value: id })
								.key(id)
								.children(
									menu
										.checkboxItemIndicator({
											element: h.span.class("icons-menu__check"),
											value: id,
										})
										?.children(SvgIcon(h, "check")),
									h.span.class("collection-filter__name").children(label),
									h.span.class("collection-filter__count").children(count.toLocaleString("en-US")),
								),
						),
					),
				),
			),
	});
};
