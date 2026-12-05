import { Array as Arr, Option, Record as Rec, String as Str } from "effect";
import { AsyncResult, Atom } from "effect/reactivity";
import { formatCollectionLabel, type IconManifest, type SketchiIcon } from "@sketchi/icon-catalog";

import { queryError, queryStatus } from "../browser/query";
import type { IconDrawings } from "./drawings";
import { filterIcons, toggleCollection } from "./filter";
import { drawingsQuery, manifestQuery } from "./queries";
import { remainingCapacity } from "./selection";

/**
 * The catalog page's state. One library mounts per page, so these are module
 * atoms its parts read directly. The search, filters, view, scroll depth and
 * selection are kept alive, so a visit to a pack or Community and back finds
 * the catalog as it was; open dialogs and menus are not. Everything derived
 * from the published manifest renders as "loading" on the server.
 */

export type IconView = "drawn" | "svg";

/** Results render a page at a time as the grid nears the viewport; 96 fills whole rows at 2–8 columns. */
export const PAGE_SIZE = 96;
/** Nothing is highlighted until the user actually navigates with the keyboard. */
export const NO_ACTIVE_INDEX = -1;

interface Catalog {
	readonly collectionOptions: readonly (readonly [string, number])[];
	readonly drawings: IconDrawings;
	readonly errorMessage: string;
	readonly icons: readonly SketchiIcon[];
	readonly status: "error" | "loading" | "ready";
}

const emptyManifest: IconManifest = {
	icons: [],
	summary: { collectionCounts: {}, totalIcons: 0 },
	version: 1,
};
const loadingCatalog: Catalog = {
	collectionOptions: [],
	drawings: {},
	errorMessage: "",
	icons: [],
	status: "loading",
};

export const catalog = Atom.make((get): Catalog => {
	const manifest = get(manifestQuery);
	const data = AsyncResult.getOrElse(manifest, () => emptyManifest);
	return {
		collectionOptions: Rec.toEntries(data.summary.collectionCounts).sort(([left], [right]) =>
			Str.localeCompare(formatCollectionLabel(right))(formatCollectionLabel(left)),
		),
		drawings: AsyncResult.getOrElse(get(drawingsQuery), () => ({})),
		errorMessage: queryError(manifest, "The icon library could not be loaded."),
		icons: data.icons,
		status: queryStatus(manifest),
	};
}).pipe(Atom.withServerValue(() => loadingCatalog));

interface Criteria {
	readonly collections: ReadonlySet<string>;
	readonly query: string;
	readonly view: IconView;
}

export const criteria = Atom.make<Criteria>({
	collections: new Set<string>(),
	query: "",
	view: "svg",
}).pipe(Atom.keepAlive);

export const allCollections = (current: Criteria): Criteria => ({
	...current,
	collections: new Set(),
});
export const toggledCollection =
	(collection: string) =>
	(current: Criteria): Criteria => ({
		...current,
		collections: toggleCollection(current.collections, collection),
	});

export const filtered = Atom.make((get) => {
	const { collections, query } = get(criteria);
	return Str.trim(query) !== "" || collections.size > 0;
});

/** The hand-drawn view only exists once drawings have loaded. */
export const view = Atom.make((get): IconView =>
	Rec.keys(get(catalog).drawings).length > 0 ? get(criteria).view : "svg",
).pipe(Atom.withServerValue((): IconView => "svg"));

export const results = Atom.make((get): readonly SketchiIcon[] => {
	const { drawings, icons } = get(catalog);
	const matches = filterIcons(icons, get(criteria));
	return get(view) === "drawn"
		? Arr.filter(matches, (icon) => Boolean(drawings[icon.slug]))
		: matches;
}).pipe(Atom.withServerValue((): readonly SketchiIcon[] => []));

interface Position {
	readonly highlightedIndex: number;
	readonly visibleCount: number;
}

/** How far the grid has rendered and which result the keyboard highlights; new criteria start over. */
export const position: Atom.Writable<Position, Position> = Atom.writable(
	(get): Position => {
		get(criteria);
		return { highlightedIndex: NO_ACTIVE_INDEX, visibleCount: PAGE_SIZE };
	},
	(context, value: Position) => context.setSelf(value),
).pipe(Atom.keepAlive);

/** A highlight past the end of the results (for example after the manifest changes) reads as none. */
export const activeIndex = Atom.make((get) => {
	const { highlightedIndex } = get(position);
	return highlightedIndex < get(results).length ? highlightedIndex : NO_ACTIVE_INDEX;
}).pipe(Atom.withServerValue(() => NO_ACTIVE_INDEX));

export const activeIcon = Atom.make(
	(get): SketchiIcon | undefined => get(results)[get(activeIndex)],
).pipe(Atom.withServerValue((): SketchiIcon | undefined => undefined));

/** Per card, so moving the highlight re-renders only the two cards it leaves and lands on. */
export const isActive = Atom.family((slug: string) =>
	Atom.make((get) => get(activeIcon)?.slug === slug).pipe(Atom.withServerValue(() => false)),
);

export const selected = Atom.make<ReadonlySet<string>>(new Set<string>()).pipe(Atom.keepAlive);

export const isSelected = Atom.family((slug: string) =>
	Atom.make((get) => get(selected).has(slug)),
);

/** The selection against the current results; icons the search hides are never exported by surprise. */
export const selection = Atom.make((get) => {
	const slugs = get(selected);
	const count = Arr.filter(get(catalog).icons, (icon) => slugs.has(icon.slug)).length;
	const inResults = Arr.filter(get(results), (icon) => slugs.has(icon.slug)).length;
	return { capacityLeft: remainingCapacity(slugs), count, hidden: count - inResults, inResults };
}).pipe(
	Atom.withServerValue(() => ({
		capacityLeft: remainingCapacity(new Set()),
		count: 0,
		hidden: 0,
		inResults: 0,
	})),
);

export const paletteOpen = Atom.make(false);
export const collectionMenuOpen = Atom.make(false);

/** The icon whose details are open, and the element to return focus to on close. */
export const detail = Atom.make<
	{ readonly opener: HTMLElement | null; readonly slug: string } | undefined
>(undefined);

export const detailIcon = Atom.make((get): SketchiIcon | undefined => {
	const open = get(detail);
	return open
		? Option.getOrUndefined(Arr.findFirst(get(catalog).icons, (icon) => icon.slug === open.slug))
		: undefined;
}).pipe(Atom.withServerValue((): SketchiIcon | undefined => undefined));
