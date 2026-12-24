import type { Html } from "effect/ui/html";

import { NamesToggle } from "../../components/drawing-toggles";
import { LoadFailure, LoadingTiles } from "../../components/load-states";
import { plural } from "../../shared/plural";
import type { DrawingDisplayState } from "../browser/drawing-display";
import { NearEndSentinel } from "../browser/near-end";
import { CatalogMessage, type CatalogModel } from "./catalog-model";
import type { CatalogResults } from "./catalog-results";
import { type CopyState, IconCard } from "./icon-card";
import { selectResultsLabel } from "./selection";

type H = Html.H<CatalogMessage>;

const VIEWS = [
	{ label: "SVG", view: "svg" },
	{ label: "Hand-drawn", view: "drawn" },
] as const;

const ViewSwitch = (h: H, model: CatalogModel) =>
	h.div
		.class("view-switch")
		.attrs({ "aria-label": "Icon style", role: "group" })
		.children(
			VIEWS.map(({ label, view }) =>
				h.button
					.key(view)
					.attrs({ "aria-pressed": `${model.view === view}`, type: "button" })
					.on("click", CatalogMessage.ChoseView({ view }))
					.children(label),
			),
		);

const SelectResults = (
	h: H,
	{ capacityLeft, pendingCount, resultCount, selectedInResults }: CatalogResults,
) => {
	const areAllSelected = pendingCount === 0;
	return h.label.class("icons-select-results").children(
		h.input
			.attrs({
				"aria-label":
					pendingCount > capacityLeft && capacityLeft > 0
						? `Select ${capacityLeft.toLocaleString()} of ${plural(resultCount, "result", "results")}`
						: "Select all results",
				type: "checkbox",
			})
			.checked(areAllSelected)
			.prop("indeterminate", selectedInResults > 0 && !areAllSelected)
			.disabled(!areAllSelected && capacityLeft === 0)
			.on(
				"change",
				areAllSelected
					? CatalogMessage.ClickedDeselectResults()
					: CatalogMessage.ClickedSelectResults(),
			),
		h.span.attr("aria-hidden", "true").children(selectResultsLabel(pendingCount, capacityLeft)),
	);
};

export const ResultsBar = (h: H, model: CatalogModel, results: CatalogResults) => {
	const { offersSelectAll, resultCount, status } = results;
	const isEmpty = status === "ready" && resultCount === 0;
	const count = isEmpty ? "No icons found" : plural(resultCount, "icon", "icons");
	return h.div.class("icons-results-bar").children(
		h.p
			.class(isEmpty ? "sr-only" : "icons-results-bar__count")
			.attrs({ "aria-live": "polite", role: "status" })
			.children(status === "ready" ? count : ""),
		h.div
			.class("icons-results-bar__view")
			.children(ViewSwitch(h, model), model.view === "drawn" && NamesToggle(h, {})),
		offersSelectAll && SelectResults(h, results),
	);
};

const NoResults = (h: H, { collections, query }: CatalogModel) => {
	const canWiden = collections.size > 0 && query.trim() !== "";
	return h.section
		.class("icons-state")
		.children(
			h.h2("No icons found"),
			h.p(
				canWiden
					? "Nothing in the chosen collections matches. Try all collections or another name."
					: "Try a brand name or a common alias, such as k8s or psql.",
			),
			h.div
				.class("icons-state__actions")
				.children(
					canWiden &&
						h.button
							.attr("type", "button")
							.on("click", CatalogMessage.ClickedAllCollections())
							.children("Search all collections"),
					h.button
						.attr("type", "button")
						.on("click", CatalogMessage.ClickedClearFilters())
						.children("Clear search and filters"),
				),
		);
};

export const ResultsList = (
	h: H,
	model: CatalogModel,
	{ activeIndex, drawings, errorMessage, resultCount, results, status }: CatalogResults,
	{ isNamed, preview }: DrawingDisplayState,
	copiedSlug: string | null,
) => {
	const failure =
		errorMessage !== null &&
		LoadFailure(h, {
			message: errorMessage,
			onRetry: CatalogMessage.ClickedRetry(),
			title: "Could not load the icon library",
		});
	if (status === "loading") return LoadingTiles(h);
	if (status === "error") return failure;
	if (resultCount === 0) return NoResults(h, model);
	const copyState = (slug: string): CopyState => {
		if (model.copyingSlug === slug) return "copying";
		return copiedSlug === slug ? "copied" : "idle";
	};
	return [
		h.section
			.id("icon-results")
			.class("icons-grid")
			.attr("aria-label", "Icon results")
			.children(
				results
					.slice(0, model.shownCount)
					.map((icon, index) =>
						h.lazy(
							IconCard,
							icon,
							model.view === "drawn" ? drawings[icon.slug] : undefined,
							copyState(icon.slug),
							index === activeIndex,
							model.selected.has(icon.slug),
							isNamed,
							preview,
						),
					),
			),
		failure,
		model.shownCount < resultCount &&
			NearEndSentinel(h, { onNear: CatalogMessage.NearedEnd(), shownCount: model.shownCount }),
	];
};
