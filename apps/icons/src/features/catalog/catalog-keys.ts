import { HtmlKeyboard, HtmlSubscription } from "effect/ui/html";

import { CatalogMessage, type CatalogModel, NO_HIGHLIGHT } from "./catalog-model";
import type { CatalogResults } from "./catalog-results";
import { SEARCH_FIELD_ID } from "./catalog-toolbar";

const ARROWS = [
	{ key: "ArrowDown", step: 1 },
	{ key: "ArrowRight", step: 1 },
	{ key: "ArrowUp", step: -1 },
	{ key: "ArrowLeft", step: -1 },
] as const;

function focusedArea(): "control" | "page" | "search" {
	const focused = document.activeElement;
	if (focused?.id === SEARCH_FIELD_ID) return "search";
	return focused?.closest("a, button, input, select, textarea, [contenteditable]")
		? "control"
		: "page";
}

/**
 * A row is listed only while its key would do something, so the browser keeps its own Select All,
 * Bookmark Page and arrow scrolling the rest of the time.
 */
export const catalogKeys = (model: CatalogModel, results: CatalogResults) =>
	HtmlSubscription.onDocument(
		"keydown",
		(payload) => {
			const area = focusedArea();
			const { activeIndex } = results;
			const copiesFirst = area === "search" && model.highlightedIndex === NO_HIGHLIGHT;
			const copied = results.results[copiesFirst ? 0 : activeIndex];
			const whileTyping = area === "search";
			const canMove = area !== "control" && results.results.length > 0;
			const canClear = model.query !== "" || model.highlightedIndex !== NO_HIGHLIGHT;
			return HtmlKeyboard.shortcuts([
				...(model.detailSlug === null
					? [
							{
								key: "k",
								message: CatalogMessage.ToggledPalette(),
								mod: true,
								whileModal: true,
								whileTyping: true,
							},
						]
					: []),
				...(model.isMenuOpen
					? []
					: [
							...(canMove
								? ARROWS.map(({ key, step }) => ({
										key,
										message: CatalogMessage.PressedArrow({ step }),
										repeat: true,
										whileTyping,
									}))
								: []),
							...(area !== "control" && copied
								? [
										{
											key: "Enter",
											message: CatalogMessage.ClickedCopy({ slug: copied.slug }),
											whileTyping,
										},
									]
								: []),
							...["/", "?"].map((key) => ({ key, message: CatalogMessage.PressedSearchKey() })),
							...(canClear
								? [{ key: "Escape", message: CatalogMessage.PressedEscape(), whileTyping: true }]
								: []),
							...(results.canSelectAll && area !== "search"
								? [{ key: "a", message: CatalogMessage.ClickedSelectResults(), mod: true }]
								: []),
							...(results.selectedCount > 0
								? [
										{
											key: "d",
											message: CatalogMessage.ClickedClearSelection(),
											mod: true,
											whileTyping: true,
										},
									]
								: []),
						]),
			])(payload);
		},
		{ preventDefault: true },
	);
