import { Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { RecipePreview } from "../../components/drawn-icon";
import { PageRoute } from "../../app/page-route";
import { DrawingDisplay } from "../browser/drawing-display";
import { PackActions } from "./pack-actions";
import { ALL_ICONS_PACK_ID, iconCount, SHELF_FIRST_PACK_IDS } from "./packs";
import { ShelvedPacks } from "./published-packs";

const PackShelfMessage = UiSchema.TaggedEnum({ ToggledMore: {} });

export const PackShelf = Html.component({
	name: "PackShelf",
	model: Schema.Struct({ isExpanded: Schema.Boolean }),
	message: PackShelfMessage,
	reads: { display: DrawingDisplay },
	queries: { shelf: { query: ShelvedPacks, args: () => ({}) } },
	restore: false,
}).make({
	init: () => ({ isExpanded: false }),
	update: { ToggledMore: ($) => $.evolve({ isExpanded: (isExpanded) => !isExpanded }) },
	view: (h, { isExpanded }) => {
		const shelf = Option.getOrUndefined(AsyncResult.value(h.queries.shelf));
		// Without the packs, the icons still work.
		if (!shelf?.packs.length) return h.div();
		const { excalidraw, packs } = shelf;
		const isMore = (packId: string) => !SHELF_FIRST_PACK_IDS.has(packId);
		const moreCount = packs.filter(({ id }) => isMore(id)).length;
		return h.section
			.class("pack-shelf")
			.attrs({ "aria-labelledby": "pack-shelf-title", "data-expanded": `${isExpanded}` })
			.children(
				h.h2.id("pack-shelf-title").class("pack-shelf__title").children("Excalidraw libraries"),
				h.ul
					.id("pack-shelf-list")
					.class("pack-shelf__list")
					.children(
						packs.map((pack) =>
							h.li
								.key(pack.id)
								.class("pack-card")
								.attrs({
									"data-more": isMore(pack.id) ? "true" : undefined,
									"data-whole-catalog": pack.id === ALL_ICONS_PACK_ID ? "true" : undefined,
								})
								.children(
									h.span
										.class("pack-card__strip")
										.attrs({ "aria-hidden": "true", "data-preview": h.reads.display.preview })
										.children(
											pack.preview.map(({ recipe }) =>
												RecipePreview(h, {
													className: "pack-card__icon",
													preview: h.reads.display.preview,
													recipe,
												}),
											),
										),
									h.span.class("pack-card__head").children(
										h.a
											.id(`pack-${pack.id}`)
											.class("pack-card__name")
											.attr("href", PageRoute.Pack.href({ params: { id: pack.id } }))
											.children(pack.name),
										h.span.class("pack-card__count").children(iconCount(pack.count)),
									),
									PackActions(h, {
										describedBy: `pack-${pack.id}`,
										excalidraw: excalidraw[pack.id],
										isNamed: false,
										pack,
										size: "compact",
									}),
								),
						),
						moreCount > 0 &&
							h.li
								.key("more")
								.class("pack-shelf__more")
								.children(
									h.button
										.class("pack-shelf__more-button")
										.attrs({
											"aria-controls": "pack-shelf-list",
											"aria-expanded": `${isExpanded}`,
											type: "button",
										})
										.on("click", PackShelfMessage.ToggledMore())
										.children(isExpanded ? "Fewer packs" : `${moreCount} more packs`),
								),
					),
			);
	},
});
