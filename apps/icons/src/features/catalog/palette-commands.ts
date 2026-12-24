import { plural } from "../../shared/plural";
import { PLAYGROUND_URL, REPO_URL, SKETCHI_WEB_HOME_URL } from "../../shared/site";
import type { PreviewMode } from "../browser/drawing-display";
import { shortcutLabel } from "../browser/modifier-key";
import { CatalogMessage, type CatalogModel } from "./catalog-model";
import type { CatalogResults } from "./catalog-results";
import type { PaletteEntry } from "./command-palette";
import { DRAWINGS_LIBRARY_PATH } from "./drawings";

interface PaletteCommand {
	readonly entry: PaletteEntry;
	readonly message: CatalogMessage;
}

const action = (id: string, name: string, message: CatalogMessage, hint?: string) => ({
	entry: { group: "Actions" as const, id, name, searchText: name, ...(hint ? { hint } : {}) },
	message,
});

const link = (name: string, href: string, opens: "here" | "in-app" | "new-tab" = "here") => ({
	entry: { group: "Links" as const, id: `link ${name}`, name, searchText: name },
	message: CatalogMessage.OpenedLink({ href, opens }),
});

const LINKS: readonly PaletteCommand[] = [
	link("Community icons", "/community", "in-app"),
	link("Docs", `${SKETCHI_WEB_HOME_URL}/docs`),
	link("GitHub", REPO_URL, "new-tab"),
	link("llms.txt", "/llms.txt"),
	link("Playground", PLAYGROUND_URL),
	link("Sketchi home", SKETCHI_WEB_HOME_URL),
];

export function paletteCommands(
	model: CatalogModel,
	results: CatalogResults,
	preview: PreviewMode,
): readonly PaletteCommand[] {
	const { canSelectAll, capacityLeft, collectionOptions, isFiltered, pendingCount, resultCount } =
		results;
	const { selectedCount } = results;
	const selectedSvgs = plural(selectedCount, "selected SVG", "selected SVGs");
	return [
		action("search", "Search icons", CatalogMessage.PressedSearchKey(), "/"),
		...(canSelectAll
			? [
					action(
						"select-results",
						pendingCount > capacityLeft
							? `Select ${capacityLeft.toLocaleString()} of these results`
							: `Select all ${plural(resultCount, "result", "results")}`,
						CatalogMessage.ClickedSelectResults(),
						shortcutLabel("A"),
					),
				]
			: []),
		...(selectedCount > 0 && model.selectionExport === null
			? [
					action(
						"copy-selected",
						`Copy ${selectedSvgs}`,
						CatalogMessage.ClickedSelectionAction({ action: "copy" }),
					),
					action(
						"download-selected",
						`Download ${selectedSvgs} as zip`,
						CatalogMessage.ClickedSelectionAction({ action: "zip" }),
					),
				]
			: []),
		...(selectedCount > 0
			? [
					action(
						"clear-selection",
						"Clear selection",
						CatalogMessage.ClickedClearSelection(),
						shortcutLabel("D"),
					),
				]
			: []),
		...(isFiltered
			? [action("clear-filters", "Clear search and filters", CatalogMessage.ClickedClearFilters())]
			: []),
		model.view === "svg"
			? action("view", "Show hand-drawn icons", CatalogMessage.ChoseView({ view: "drawn" }))
			: action("view", "Show SVG icons", CatalogMessage.ChoseView({ view: "svg" })),
		action(
			"download-drawings",
			"Download the hand-drawn Excalidraw library",
			CatalogMessage.OpenedLink({ href: DRAWINGS_LIBRARY_PATH, opens: "here" }),
		),
		action(
			"preview",
			preview === "light" ? "Use dark preview" : "Use light preview",
			CatalogMessage.ChosePreview({ preview: preview === "light" ? "dark" : "light" }),
		),
		...(model.collections.size > 0
			? [
					{
						entry: {
							group: "Collections" as const,
							id: "collection",
							name: "All collections",
							searchText: "All collections",
						},
						message: CatalogMessage.ClickedAllCollections(),
					},
				]
			: []),
		...collectionOptions.map(({ count, id, label }) => ({
			entry: {
				group: "Collections" as const,
				hint: count.toLocaleString(),
				id: `collection ${id}`,
				isChecked: model.collections.has(id),
				name: label,
				searchText: `collection ${label} ${id}`,
			},
			message: CatalogMessage.ToggledCollection({ collection: id }),
		})),
		...LINKS,
	];
}
