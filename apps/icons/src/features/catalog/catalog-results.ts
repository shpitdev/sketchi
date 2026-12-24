import { formatCollectionLabel, type IconManifest, type SketchiIcon } from "@sketchi/icon-catalog";
import { Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import type { Query } from "effect/ui";

import { failureMessage, loadedIcons } from "../browser/query";
import type { CatalogDrawings, CatalogIcons, FirstCatalogIcons } from "./catalog-icons";
import { type CatalogModel, NO_HIGHLIGHT } from "./catalog-model";
import type { IconDrawings } from "./drawings";
import { filterIcons } from "./filter";
import { remainingCapacity, SELECTION_LIMIT } from "./selection";

const NO_ICONS: readonly SketchiIcon[] = [];
const NO_DRAWINGS: IconDrawings = {};

/** Keeps the latest answer only: a render, its shortcuts and its update all ask the same question. */
function rememberLatest<Args extends readonly unknown[], Answer>(ask: (...args: Args) => Answer) {
	let latest: { readonly args: Args; readonly answer: Answer } | undefined;
	return (...args: Args): Answer => {
		if (!latest?.args.every((arg, index) => arg === args[index]))
			latest = { answer: ask(...args), args };
		return latest.answer;
	};
}

const findResults = rememberLatest(
	(
		icons: readonly SketchiIcon[],
		collections: ReadonlySet<string>,
		query: string,
		drawings: IconDrawings | undefined,
	) => {
		const matches = filterIcons(icons, { collections, query });
		return drawings ? matches.filter((icon) => drawings[icon.slug]) : matches;
	},
);

const collectionOptionsOf = rememberLatest((manifest: IconManifest | undefined) =>
	Object.entries(manifest?.summary.collectionCounts ?? {})
		.map(([id, count]) => ({ count, id, label: formatCollectionLabel(id) }))
		.sort((left, right) => left.label.localeCompare(right.label)),
);
export type CollectionOption = ReturnType<typeof collectionOptionsOf>[number];

interface CatalogQueries {
	readonly drawings: Query.Result<typeof CatalogDrawings>;
	readonly firstIcons: Query.Result<typeof FirstCatalogIcons>;
	readonly icons: Query.Result<typeof CatalogIcons>;
}

export function catalogResults(model: CatalogModel, queries: CatalogQueries) {
	const manifest = Option.getOrUndefined(loadedIcons(queries));
	const drawings = Option.getOrUndefined(AsyncResult.value(queries.drawings));
	const isWhole = manifest !== undefined && manifest.icons.length >= manifest.summary.totalIcons;
	const isDrawnView = model.view === "drawn";
	const isFiltered = model.query.trim() !== "" || model.collections.size > 0;
	const isNarrowed = isFiltered || isDrawnView;
	const errorMessage = failureMessage(
		...(isWhole ? [] : [queries.icons, queries.firstIcons]),
		...(isDrawnView ? [queries.drawings] : []),
	);
	const canList = manifest !== undefined && (isWhole || !isNarrowed) && (drawings || !isDrawnView);
	const icons = manifest?.icons ?? NO_ICONS;
	const results = canList
		? findResults(icons, model.collections, model.query, isDrawnView ? drawings : undefined)
		: NO_ICONS;
	const resultCount = canList && !isNarrowed ? manifest.summary.totalIcons : results.length;
	const selectedCount = model.selected.size;
	const selectedInResults = results.filter((icon) => model.selected.has(icon.slug)).length;
	const pendingCount = resultCount - selectedInResults;
	const capacityLeft = remainingCapacity(model.selected);
	// Selecting the whole unfiltered library is never the point, so select-all only appears once a
	// search or filter has narrowed things down, or when everything fits under the cap.
	const offersSelectAll =
		canList && resultCount > 0 && (isFiltered || resultCount <= SELECTION_LIMIT);
	return {
		activeIndex: model.highlightedIndex < results.length ? model.highlightedIndex : NO_HIGHLIGHT,
		canSelectAll: offersSelectAll && pendingCount > 0 && capacityLeft > 0,
		capacityLeft,
		collectionOptions: collectionOptionsOf(manifest),
		drawings: drawings ?? NO_DRAWINGS,
		errorMessage,
		icons,
		isFiltered,
		offersSelectAll,
		pendingCount,
		resultCount,
		results,
		selectedCount,
		selectedInResults,
		shownCount: Math.min(results.length, model.shownCount),
		status: canList
			? ("ready" as const)
			: errorMessage === null
				? ("loading" as const)
				: ("error" as const),
	};
}
export type CatalogResults = ReturnType<typeof catalogResults>;
