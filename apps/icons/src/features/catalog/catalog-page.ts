import { Effect, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Query, Router } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";

import { PageRoute } from "../../app/page-route";
import { SiteFooter } from "../../app/site-footer";
import { SiteHeader } from "../../app/site-header";
import { ModalLayer } from "../../components/modal-layer";
import { DrawingDisplay, DrawingDisplayMessage } from "../browser/drawing-display";
import { ExportFeedback, ExportReport, ExportToast } from "../browser/export-feedback";
import { PackShelf } from "../packs/pack-shelf";
import { ShelvedPacks } from "../packs/published-packs";
import { CatalogDrawings, CatalogIcons, FirstCatalogIcons } from "./catalog-icons";
import { catalogKeys } from "./catalog-keys";
import { CatalogMessage, CatalogModel, NO_HIGHLIGHT, PAGE_SIZE } from "./catalog-model";
import { catalogResults, type CatalogResults } from "./catalog-results";
import { ResultsBar, ResultsList } from "./catalog-results-view";
import { CatalogToolbar, SearchField } from "./catalog-toolbar";
import { toggleCollection } from "./filter";
import { CopyButtons } from "./icon-card";
import { IconDetail } from "./icon-detail";
import { CopyIcon, ExportIconDetail, ExportSelection } from "./icon-exports";
import { paletteCommands } from "./palette-commands";
import { applySelectionEvent, describeSelectionNotice, type SelectionEvent } from "./selection";
import { SelectionBar } from "./selection-bar";

const CommandPalette = Component.lazy("CommandPalette", () =>
	import("./command-palette").then((module) => module.CommandPalette),
);

const PageNavigation = Router.navigable(PageRoute);

const RefetchCatalog = Command.make("RefetchCatalog", {}, () =>
	Query.invalidate(FirstCatalogIcons, CatalogIcons, CatalogDrawings, ShelvedPacks).pipe(
		Effect.as(Component.noop),
	),
);

const OpenLink = Command.make(
	"OpenLink",
	{ args: { href: Schema.String, isNewTab: Schema.Boolean } },
	({ href, isNewTab }) =>
		Effect.sync(() => {
			if (isNewTab) window.open(href, "_blank", "noopener,noreferrer");
			else window.location.assign(href);
			return Component.noop;
		}),
);

const RunPaletteCommand = Command.make(
	"RunPaletteCommand",
	{ args: { message: CatalogMessage } },
	({ message }) => Effect.succeed(message),
);

const focusSearch = HtmlCommand.Focus.make({ ref: SearchField }).pipe(Command.asNoop);

/** A changed search, filter or view starts its list from the top. */
const freshList = {
	highlightedIndex: NO_HIGHLIGHT,
	needsWholeCatalog: true,
	shownCount: PAGE_SIZE,
};

export const CatalogPage = Html.component({
	name: "CatalogPage",
	props: Schema.Struct({ isShown: Schema.Boolean }),
	model: CatalogModel,
	message: CatalogMessage,
	reads: { display: DrawingDisplay, feedback: ExportFeedback },
	queries: {
		firstIcons: {
			query: FirstCatalogIcons,
			args: ({ props }) => (props.isShown ? {} : undefined),
		},
		icons: {
			query: CatalogIcons,
			args: ({ model, props }) => (props.isShown && model.needsWholeCatalog ? {} : undefined),
			onChange: (result) =>
				AsyncResult.isSuccess(result) ? CatalogMessage.LoadedWholeCatalog() : undefined,
		},
		drawings: {
			query: CatalogDrawings,
			args: ({ model }) => (model.view === "drawn" || model.detailSlug !== null ? {} : undefined),
		},
	},
	restore: false,
}).make({
	init: () => ({
		busyDetailAction: null,
		collections: new Set<string>(),
		copyingSlug: null,
		detailSlug: null,
		highlightedIndex: NO_HIGHLIGHT,
		isMenuOpen: false,
		isPaletteOpen: false,
		needsWholeCatalog: false,
		query: "",
		selected: new Set<string>(),
		selectionExport: null,
		shownCount: PAGE_SIZE,
		view: "svg" as const,
	}),
	onPropsChange: ({ isShown }, previous) =>
		previous.isShown && !isShown ? CatalogMessage.LeftPage() : undefined,
	update: ($, message) => {
		const { model } = $;
		const results = () => catalogResults(model, $.queries);
		const iconOf = (slug: string) => results().icons.find((icon) => icon.slug === slug);
		const drawnOf = (slug: string) => {
			const recipe = results().drawings[slug];
			return recipe ? { isNamed: $.reads.display.isNamed, recipe } : null;
		};
		const announce = (notice: string) => ExportReport.Announced({ notice });
		const select = (event: SelectionEvent) => {
			const { notice, slugs } = applySelectionEvent(model.selected, event);
			const next = $.set({ ...model, selected: slugs });
			return notice ? next.send(ExportFeedback, announce(describeSelectionNotice(notice))) : next;
		};
		const resultSlugs = () => results().results.map((icon) => icon.slug);
		const revealHighlight = (next: CatalogModel) => {
			const { activeIndex, results: list } = catalogResults(next, $.queries);
			const slug = list[activeIndex]?.slug;
			if (slug === undefined) return next;
			return $.set(next).run(
				HtmlCommand.ScrollIntoView.make({
					options: { block: "nearest" },
					ref: CopyButtons.at(slug),
				}).pipe(Command.asNoop),
			);
		};
		return CatalogMessage.match(message, {
			LeftPage: () => ({ ...model, detailSlug: null, isMenuOpen: false, isPaletteOpen: false }),

			ChangedQuery: ({ query }) => ({ ...model, ...freshList, query }),
			ClickedClearQuery: () => $.set({ ...model, ...freshList, query: "" }).run(focusSearch),
			FocusedSearch: () => ({ ...model, needsWholeCatalog: true }),
			ToggledCollection: ({ collection }) => ({
				...model,
				...freshList,
				collections: toggleCollection(model.collections, collection),
			}),
			ClickedAllCollections: () => ({ ...model, ...freshList, collections: new Set<string>() }),
			ClickedClearFilters: () => ({
				...model,
				...freshList,
				collections: new Set<string>(),
				query: "",
			}),
			ChoseView: ({ view }) => ({ ...model, ...freshList, view }),
			NearedEnd: () => ({
				...model,
				needsWholeCatalog: true,
				shownCount: Math.max(model.shownCount, results().shownCount + PAGE_SIZE),
			}),
			// The arrow keys can move past the first screenful before the rest is in.
			LoadedWholeCatalog: () =>
				model.highlightedIndex >= PAGE_SIZE ? revealHighlight(model) : model,
			ClickedRetry: () => $.run(RefetchCatalog.make()),

			PressedArrow: ({ step }) => {
				const { resultCount } = results();
				if (resultCount === 0) return model;
				const fromNone = step === 1 ? 0 : resultCount - 1;
				const index =
					model.highlightedIndex === NO_HIGHLIGHT
						? fromNone
						: (model.highlightedIndex + step + resultCount) % resultCount;
				return revealHighlight({
					...model,
					highlightedIndex: index,
					needsWholeCatalog: true,
					shownCount: Math.max(model.shownCount, index + 1),
				});
			},
			PressedSearchKey: () => $.run(focusSearch),
			PressedEscape: () =>
				model.query
					? $.set({ ...model, ...freshList, query: "" }).run(focusSearch)
					: { ...model, highlightedIndex: NO_HIGHLIGHT },

			ClickedCopy: ({ slug }) => {
				const icon = iconOf(slug);
				if (!icon || model.copyingSlug !== null) return model;
				const drawn = model.view === "drawn" ? drawnOf(slug) : null;
				const finished = (notice: string, isDone: boolean) => () =>
					CatalogMessage.FinishedCopy({ isDone, notice, slug });
				return $.set({ ...model, copyingSlug: slug }).run(
					CopyIcon.make({ drawn, icon }).pipe(
						Command.match({
							onFailure: finished(`Could not copy ${icon.name}. Try again.`, false),
							onSuccess: finished(
								drawn
									? `${icon.name} copied. Paste it into Excalidraw.`
									: `${icon.name} SVG copied.`,
								true,
							),
						}),
					),
				);
			},
			FinishedCopy: ({ isDone, notice, slug }) =>
				$.set({ ...model, copyingSlug: null }).send(
					ExportFeedback,
					isDone ? ExportReport.Copied({ notice, slug }) : announce(notice),
				),

			ToggledSelected: ({ slug }) => select({ slug, type: "toggle" }),
			ClickedSelectResults: () => select({ slugs: resultSlugs(), type: "select-all" }),
			ClickedDeselectResults: () => select({ slugs: resultSlugs(), type: "deselect" }),
			ClickedClearSelection: () => select({ type: "clear" }),
			ClickedSelectionAction: ({ action }) => {
				const icons = results().icons.filter((icon) => model.selected.has(icon.slug));
				if (model.selectionExport) return model;
				return $.set({
					...model,
					selectionExport: { action, doneCount: 0, totalCount: icons.length },
				}).run(
					ExportSelection.make({ action, icons }).pipe(
						Command.map((report) => CatalogMessage.ReportedSelectionExport({ report })),
					),
				);
			},
			ReportedSelectionExport: ({ report }) =>
				report._tag === "Finished"
					? $.set({ ...model, selectionExport: null }).send(ExportFeedback, announce(report.notice))
					: {
							...model,
							selectionExport: model.selectionExport && {
								...model.selectionExport,
								doneCount: report.doneCount,
							},
						},

			OpenedDetail: ({ slug }) => ({ ...model, detailSlug: slug }),
			ClosedDetail: () => ({ ...model, detailSlug: null }),
			ClickedDetailAction: ({ action }) => {
				const icon = model.detailSlug === null ? undefined : iconOf(model.detailSlug);
				if (!icon || model.busyDetailAction) return model;
				return $.set({ ...model, busyDetailAction: action }).run(
					ExportIconDetail.make({ action, drawn: drawnOf(icon.slug), icon }).pipe(
						Command.match({
							onFailure: () =>
								CatalogMessage.FinishedDetailAction({
									notice: `Could not complete that action for ${icon.name}.`,
								}),
							onSuccess: (notice) => CatalogMessage.FinishedDetailAction({ notice }),
						}),
					),
				);
			},
			FinishedDetailAction: ({ notice }) =>
				$.set({ ...model, busyDetailAction: null }).send(ExportFeedback, announce(notice)),

			RequestedMenuOpen: () => ({ ...model, isMenuOpen: true }),
			RequestedMenuClose: () => ({ ...model, isMenuOpen: false }),
			ToggledPalette: () => ({ ...model, isPaletteOpen: !model.isPaletteOpen }),
			ClosedPalette: () => ({ ...model, isPaletteOpen: false }),
			ChosePaletteCommand: ({ id }) => {
				const chosen = paletteCommands(model, results(), $.reads.display.preview).find(
					({ entry }) => entry.id === id,
				);
				const closed = $.set({ ...model, isPaletteOpen: false });
				return chosen ? closed.run(RunPaletteCommand.make({ message: chosen.message })) : closed;
			},
			ChosePreview: ({ preview }) =>
				$.send(DrawingDisplay, DrawingDisplayMessage.ChosePreview({ preview })),
			OpenedLink: ({ href, opens }) =>
				$.run(
					opens === "in-app"
						? PageNavigation.Community.push().pipe(Command.asNoop)
						: OpenLink.make({ href, isNewTab: opens === "new-tab" }),
				),
		});
	},
	subscriptions: ({ model, props, queries }) => [
		props.isShown && catalogKeys(model, catalogResults(model, queries)),
	],
	view: (h, model) => {
		const { display, feedback } = h.reads;
		const results: CatalogResults = catalogResults(model, h.queries);
		const detailIcon = results.icons.find((icon) => icon.slug === model.detailSlug);
		const drawing = detailIcon && results.drawings[detailIcon.slug];
		return h.div.class("icons-product").children(
			SiteHeader(h, {
				props: { hasCommands: true, section: "catalog" },
				onEmit: { RequestedCommands: () => CatalogMessage.ToggledPalette() },
			}),
			h.main
				.class("icons-main")
				.children(
					h.div
						.class("icons-shell")
						.children(
							h.h1.class("sr-only").children("Sketchi Icons"),
							PackShelf(h, {}),
							CatalogToolbar(h, model, results),
							ResultsBar(h, model, results),
							ResultsList(h, model, results, display, feedback.copiedSlug),
						),
				),
			SiteFooter(h),
			IconDetail(h, {
				busyAction: model.busyDetailAction,
				display,
				drawing: drawing ?? (AsyncResult.isInitial(h.queries.drawings) ? "loading" : null),
				icon: detailIcon,
			}),
			ModalLayer(h, {
				content: model.isPaletteOpen
					? [
							CommandPalette(h, {
								props: {
									entries: paletteCommands(model, results, display.preview).map(
										({ entry }) => entry,
									),
								},
								onEmit: { Chose: ({ id }) => CatalogMessage.ChosePaletteCommand({ id }) },
							}),
						]
					: null,
				label: "Commands",
				onClose: CatalogMessage.ClosedPalette(),
			}),
			results.selectedCount > 0 && SelectionBar(h, model, results),
			!detailIcon && ExportToast(h, {}),
		);
	},
});
