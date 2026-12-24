import { Array, Effect, Option, Schema, String } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";

import { pageHead } from "../../app/page-head";
import { SiteFooter } from "../../app/site-footer";
import { SiteHeader } from "../../app/site-header";
import { NamesToggle, PreviewToggle } from "../../components/drawing-toggles";
import { LoadFailure, LoadingTiles } from "../../components/load-states";
import { SvgIcon } from "../../components/svg-icon";
import { plural } from "../../shared/plural";
import { COMMUNITY_DESCRIPTION } from "../../shared/site";
import { DrawingDisplay } from "../browser/drawing-display";
import { ExportFeedback, ExportToast } from "../browser/export-feedback";
import { NearEndSentinel } from "../browser/near-end";
import { failureMessage } from "../browser/query";
import { CopyDrawing, PreloadExportOnUse } from "../export/copy-drawing";
import { CommunityCard } from "./community-card";
import { CommunityDetail } from "./community-detail";
import { CopySlug, DownloadLibrary } from "./community-exports";
import {
	bareSlug,
	CommunityIcon,
	type CommunityIconEntry,
	CommunityIcons,
	RefetchCommunityIcons,
} from "./community-icons";
import { CommunityMessage } from "./community-message";

const CommunitySearch = Html.ref("CommunitySearch", "input");

/** Only the browser opens it, because the details show the date the way the reader's locale does. */
const OpenLinkedIcon = Command.make(
	"OpenLinkedIcon",
	{ args: { slug: Schema.String } },
	({ slug }) => Effect.succeed(CommunityMessage.OpenedDetail({ slug })),
);

/** A linked icon can be missing from the part of the gallery loaded so far. */
const findIcon = (
	icons: readonly CommunityIconEntry[],
	linked: CommunityIconEntry | null | undefined,
	slug: string | null,
) =>
	Option.getOrUndefined(
		Array.findFirst(linked ? [...icons, linked] : icons, (icon) => icon.slug === slug),
	);

const LinkedIconAlert = (
	h: Html.H<CommunityMessage>,
	{ canRetry, title }: { readonly canRetry: boolean; readonly title: string },
) =>
	h.section
		.class("icons-state community-linked")
		.attr("role", "alert")
		.children(
			h.h2(title),
			canRetry &&
				h.button
					.attr("type", "button")
					.on("click", CommunityMessage.ClickedRetry())
					.children("Try again"),
		);

const EmptyGallery = (h: Html.H<CommunityMessage>, isSearching: boolean) =>
	h.section
		.class("icons-state")
		.children(
			h.h2(isSearching ? "No icons found" : "No community icons yet"),
			isSearching
				? h.div
						.class("icons-state__actions")
						.children(
							h.button
								.attr("type", "button")
								.on("click", CommunityMessage.ClickedClearSearch())
								.children("Clear search"),
						)
				: h.p("Draw one with ", h.code("sketchi icon draw --publish"), "."),
		);

export const CommunityPage = Html.component({
	name: "CommunityPage",
	props: Schema.Struct({ linkedSlug: Schema.NullOr(Schema.String), path: Schema.String }),
	model: Schema.Struct({ openedSlug: Schema.NullOr(Schema.String), search: Schema.String }),
	message: CommunityMessage,
	reads: { display: DrawingDisplay, feedback: ExportFeedback },
	queries: {
		icons: {
			query: CommunityIcons,
			args: ({ model }) => ({ search: String.trim(model.search) }),
			debounce: "200 millis",
		},
		linked: {
			query: CommunityIcon,
			args: ({ props }) => (props.linkedSlug === null ? undefined : { slug: props.linkedSlug }),
		},
	},
	restore: false,
}).make({
	init: ($) => {
		const start = $.set({ openedSlug: null, search: "" });
		const { linkedSlug } = $.props;
		return linkedSlug === null ? start : start.run(OpenLinkedIcon.make({ slug: linkedSlug }));
	},
	update: ($, message) => {
		const { model } = $;
		const shown = (): readonly CommunityIconEntry[] =>
			Option.match(AsyncResult.value($.queries.icons), {
				onNone: () => [],
				onSome: ({ items }) => items,
			});
		const iconOf = (slug: string | null) =>
			findIcon(shown(), Option.getOrNull(AsyncResult.value($.queries.linked)), slug);
		const copyDrawing = (icon: CommunityIconEntry) =>
			CopyDrawing.make({
				icon: { name: icon.name, recipe: icon.recipe, slug: bareSlug(icon.slug) },
				isNamed: $.reads.display.isNamed,
				origin: "community",
			}).pipe(Command.map((report) => CommunityMessage.FinishedExport({ report })));
		const downloadLibrary = (baseName: string, icons: readonly CommunityIconEntry[]) =>
			$.run(DownloadLibrary.make({ baseName, icons, isNamed: $.reads.display.isNamed }));
		return CommunityMessage.match(message, {
			ChangedSearch: ({ search }) => $.evolve({ search }),
			ClickedClearSearch: () =>
				$.evolve({ search: "" }).run(
					HtmlCommand.Focus.make({ ref: CommunitySearch }).pipe(Command.asNoop),
				),
			NearedEnd: () => $.loadMore("icons"),
			ClickedRetry: () => $.run(RefetchCommunityIcons.make()),
			ClickedCopy: ({ slug }) => {
				const icon = iconOf(slug);
				return icon ? $.run(copyDrawing(icon)) : model;
			},
			ClickedDownloadAll: () => downloadLibrary("sketchi-community", shown()),
			OpenedDetail: ({ slug }) => $.evolve({ openedSlug: slug }),
			ClosedDetail: () => $.evolve({ openedSlug: null }),
			ClickedDetailAction: ({ action }) => {
				const icon = iconOf(model.openedSlug);
				if (!icon) return model;
				if (action === "copy-excalidraw") return $.run(copyDrawing(icon));
				if (action === "copy-slug")
					return $.run(CopySlug.make({ name: icon.name, slug: icon.slug }));
				return downloadLibrary(bareSlug(icon.slug), [icon]);
			},
			FinishedExport: ({ report }) => $.send(ExportFeedback, report),
		});
	},
	head: ({ props }) =>
		pageHead({
			description: COMMUNITY_DESCRIPTION,
			path: props.path,
			title: "Community icons · Sketchi Icons",
		}),
	view: (h, { openedSlug, search }) => {
		const { display, feedback } = h.reads;
		const { linkedSlug } = h.props;
		const { icons: iconsResult, linked: linkedResult } = h.queries;
		const list = Option.getOrUndefined(AsyncResult.value(iconsResult));
		const icons = list?.items ?? [];
		const hasMore = list !== undefined && list.more._tag !== "End";
		const linked = Option.getOrUndefined(AsyncResult.value(linkedResult));
		const opened = findIcon(icons, linked, openedSlug);
		const isSearching = String.trim(search) !== "";
		const isEmpty = list !== undefined && icons.length === 0;
		const listFailure = failureMessage(iconsResult);
		const moreFailure = list?.more._tag === "Failed" ? list.more.error.message : null;
		const count = () => {
			if (!list || listFailure !== null) return "";
			if (isEmpty) return isSearching ? "No icons found" : "No community icons yet";
			return hasMore
				? `${icons.length.toLocaleString("en-US")}+ icons`
				: plural(icons.length, "icon", "icons");
		};
		const errorMessage = listFailure ?? moreFailure;
		const failure =
			errorMessage !== null &&
			LoadFailure(h, {
				message: errorMessage,
				onRetry:
					listFailure === null ? CommunityMessage.NearedEnd() : CommunityMessage.ClickedRetry(),
				title: "Could not load community icons",
			});
		return h.div
			.class("icons-product")
			.onMount(PreloadExportOnUse())
			.children(
				SiteHeader(h, { props: { hasCommands: false, section: "community" } }),
				h.main.class("icons-main").children(
					h.div.class("icons-shell").children(
						h.div.class("icons-toolbar community-toolbar").children(
							h.h1.class("sr-only").children("Community icons"),
							h.div.class("icons-search").children(
								SvgIcon(h, "search", "icons-search__icon"),
								h.input
									.ref(CommunitySearch)
									.attrs({
										"aria-controls": "community-results",
										"aria-label": "Search community icons",
										autocomplete: "off",
										enterkeyhint: "search",
										placeholder: "Search community icons",
										spellcheck: "false",
										type: "search",
									})
									.value(search)
									.on("input", ({ value }) => CommunityMessage.ChangedSearch({ search: value })),
								search !== "" &&
									h.button
										.class("icons-search__clear")
										.attrs({
											"aria-label": "Clear search",
											title: "Clear search",
											type: "button",
										})
										.on("click", CommunityMessage.ClickedClearSearch())
										.children(SvgIcon(h, "x")),
							),
							h.button
								.class("community-download")
								.attr("type", "button")
								.disabled(icons.length === 0)
								.on("click", CommunityMessage.ClickedDownloadAll())
								.children(
									SvgIcon(h, "download"),
									h.span(
										"Download ",
										h.span
											.class("community-download__scope")
											.children(display.isNamed ? "with names" : "library"),
									),
								),
							h.div
								.class("community-toolbar__view")
								.children(NamesToggle(h, {}), PreviewToggle(h, {})),
						),
						h.div
							.class("icons-results-bar")
							.attr("data-empty", isEmpty ? "true" : undefined)
							.children(
								h.p
									.class(isEmpty ? "sr-only" : "icons-results-bar__count")
									.attrs({ "aria-live": "polite", role: "status" })
									.children(count()),
							),
						linkedSlug !== null &&
							linked === null &&
							LinkedIconAlert(h, {
								canRetry: false,
								title: `${linkedSlug} is not published`,
							}),
						linkedSlug !== null &&
							AsyncResult.isFailure(linkedResult) &&
							LinkedIconAlert(h, {
								canRetry: true,
								title: `Could not load ${linkedSlug}`,
							}),
						!list && !failure && LoadingTiles(h),
						isEmpty && EmptyGallery(h, isSearching),
						icons.length > 0 &&
							h.section
								.id("community-results")
								.class("icons-grid")
								.attr("aria-label", "Community icons")
								.children(
									Array.map(icons, (icon) =>
										h.lazy(
											CommunityCard,
											icon,
											feedback.copiedSlug === bareSlug(icon.slug),
											display.isNamed,
											display.preview,
										),
									),
								),
						failure,
						list?.more._tag === "Available" &&
							NearEndSentinel(h, {
								onNear: CommunityMessage.NearedEnd(),
								shownCount: icons.length,
							}),
					),
				),
				SiteFooter(h),
				CommunityDetail(h, display, opened),
				!opened && ExportToast(h, {}),
			);
	},
});
