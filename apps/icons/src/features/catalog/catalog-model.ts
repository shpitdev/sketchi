import { Schema } from "effect";
import { UiSchema } from "effect/ui";

import { PreviewMode } from "../browser/drawing-display";
import { IconDetailAction, SelectionAction, SelectionExportReport } from "./icon-exports";

/** 96 fills whole rows at 2–8 columns. */
export const PAGE_SIZE = 96;
export const NO_HIGHLIGHT = -1;

const IconView = Schema.Literals(["svg", "drawn"]);

const Slugs = Schema.ReadonlySet(Schema.String);

export const CatalogModel = Schema.Struct({
	collections: Slugs,
	highlightedIndex: Schema.Number,
	needsWholeCatalog: Schema.Boolean,
	query: Schema.String,
	selected: Slugs,
	shownCount: Schema.Number,
	view: IconView,

	busyDetailAction: Schema.NullOr(IconDetailAction),
	copyingSlug: Schema.NullOr(Schema.String),
	detailSlug: Schema.NullOr(Schema.String),
	isMenuOpen: Schema.Boolean,
	isPaletteOpen: Schema.Boolean,
	selectionExport: Schema.NullOr(
		Schema.Struct({ action: SelectionAction, doneCount: Schema.Number, totalCount: Schema.Number }),
	),
});
export type CatalogModel = typeof CatalogModel.Type;

export const CatalogMessage = UiSchema.TaggedEnum({
	LeftPage: {},

	ChangedQuery: { query: Schema.String },
	ClickedClearQuery: {},
	FocusedSearch: {},
	ToggledCollection: { collection: Schema.String },
	ClickedAllCollections: {},
	ClickedClearFilters: {},
	ChoseView: { view: IconView },
	NearedEnd: {},
	LoadedWholeCatalog: {},
	ClickedRetry: {},

	PressedArrow: { step: Schema.Literals([1, -1]) },
	PressedSearchKey: {},
	PressedEscape: {},

	ClickedCopy: { slug: Schema.String },
	FinishedCopy: { slug: Schema.String, isDone: Schema.Boolean, notice: Schema.String },

	ToggledSelected: { slug: Schema.String },
	ClickedSelectResults: {},
	ClickedDeselectResults: {},
	ClickedClearSelection: {},
	ClickedSelectionAction: { action: SelectionAction },
	ReportedSelectionExport: { report: SelectionExportReport },

	OpenedDetail: { slug: Schema.String },
	ClosedDetail: {},
	ClickedDetailAction: { action: IconDetailAction },
	FinishedDetailAction: { notice: Schema.String },

	RequestedMenuOpen: {},
	RequestedMenuClose: {},
	ToggledPalette: {},
	ClosedPalette: {},
	ChosePaletteCommand: { id: Schema.String },
	ChosePreview: { preview: PreviewMode },
	OpenedLink: { href: Schema.String, opens: Schema.Literals(["here", "in-app", "new-tab"]) },
});
export type CatalogMessage = typeof CatalogMessage.Type;
