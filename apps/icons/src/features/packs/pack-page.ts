import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { NotFoundPage } from "../../app/not-found-page";
import { pageHead } from "../../app/page-head";
import { SiteFooter } from "../../app/site-footer";
import { SiteHeader } from "../../app/site-header";
import { NamesToggle, PreviewToggle } from "../../components/drawing-toggles";
import { DrawnIcon } from "../../components/drawn-icon";
import { LoadFailure, LoadingTiles } from "../../components/load-states";
import { DrawingDisplay, type PreviewMode } from "../browser/drawing-display";
import { ExportFeedback, ExportReport, ExportToast } from "../browser/export-feedback";
import { NearEndSentinel } from "../browser/near-end";
import { failureMessage } from "../browser/query";
import { CopyDrawing, PreloadExportOnUse } from "../export/copy-drawing";
import { packDescription, packImage } from "./meta";
import { PackActions } from "./pack-actions";
import { findPack, iconCount, type PackIcon, packPagePath } from "./packs";
import { PackIcons, RefetchPackIcons, ShelvedPack } from "./published-packs";

const PAGE_SIZE = 96;

const PackPageMessage = UiSchema.TaggedEnum({
	NearedEnd: {},
	ClickedRetry: {},
	ClickedCopy: { slug: Schema.String },
	FinishedCopy: { report: ExportReport },
});

const PackCard = (
	h: Html.H<typeof PackPageMessage.Type>,
	{ name, recipe, slug }: PackIcon,
	isCopied: boolean,
	isNamed: boolean,
	preview: PreviewMode,
) =>
	h.article
		.key(slug)
		.class("icon-card")
		.children(
			h.button
				.class("icon-card__copy")
				.attrs({ "aria-label": `Copy ${name} for Excalidraw`, type: "button" })
				.on("click", PackPageMessage.ClickedCopy({ slug }))
				.children(
					h.span
						.class("icon-card__preview")
						.attr("data-preview", preview)
						.children(
							DrawnIcon(h, {
								className: "icon-card__drawing",
								name: isNamed ? name : null,
								preview,
								recipe,
							}),
							h.span.class("icon-card__copy-cue").children(isCopied ? "Copied" : "Copy"),
						),
					!isNamed && h.span.class("icon-card__name").children(name),
				),
		);

export const PackPage = Html.component({
	name: "PackPage",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({ needsWholePack: Schema.Boolean, shownCount: Schema.Number }),
	message: PackPageMessage,
	reads: { display: DrawingDisplay, feedback: ExportFeedback },
	queries: {
		shelved: {
			query: ShelvedPack,
			args: ({ props: { id } }) => (findPack(id) ? { id } : undefined),
		},
		icons: {
			query: PackIcons,
			args: ({ model, props: { id } }) =>
				findPack(id) ? { id, isWhole: model.needsWholePack } : undefined,
		},
	},
	restore: false,
}).make({
	init: () => ({ needsWholePack: false, shownCount: PAGE_SIZE }),
	update: {
		NearedEnd: ($) =>
			$.evolve({
				needsWholePack: true,
				shownCount: (count) => ($.model.needsWholePack ? count + PAGE_SIZE : count),
			}),
		ClickedRetry: ($) => $.run(RefetchPackIcons.make()),
		ClickedCopy: ($, { slug }) => {
			const icon = AsyncResult.value($.queries.icons).pipe(
				Option.flatMap(Array.findFirst((candidate) => candidate.slug === slug)),
				Option.getOrUndefined,
			);
			if (!icon) return $.model;
			return $.run(
				CopyDrawing.make({ icon, isNamed: $.reads.display.isNamed, origin: "catalog" }).pipe(
					Command.map((report) => PackPageMessage.FinishedCopy({ report })),
				),
			);
		},
		FinishedCopy: ($, { report }) => $.send(ExportFeedback, report),
	},
	head: ({ queries }) => {
		const shelved = Option.getOrNull(AsyncResult.value(queries.shelved));
		return shelved
			? pageHead({
					description: packDescription(shelved.pack),
					image: packImage(shelved.pack),
					path: packPagePath(shelved.pack.id),
					title: `${shelved.pack.name} · Sketchi Icons`,
				})
			: [];
	},
	view: (h, { shownCount }) => {
		const { display, feedback } = h.reads;
		const { icons: iconsResult, shelved: shelvedResult } = h.queries;
		const shelved = Option.getOrUndefined(AsyncResult.value(shelvedResult));
		if (shelved === null || !findPack(h.props.id)) return NotFoundPage(h);
		const icons = Option.getOrUndefined(AsyncResult.value(iconsResult));
		const pack = shelved?.pack;
		const errorMessage = failureMessage(shelvedResult, iconsResult);
		return h.div
			.class("icons-product")
			.onMount(PreloadExportOnUse())
			.children(
				SiteHeader(h, { props: { hasCommands: false, section: null } }),
				h.main.class("icons-main").children(
					h.div.class("icons-shell").children(
						pack &&
							h.div.class("pack-hero").children(
								h.div
									.class("pack-hero__heading")
									.children(
										h.h1.id("pack-title").class("pack-hero__title").children(pack.name),
										h.p.class("pack-hero__count").children(iconCount(pack.count)),
									),
								PackActions(h, {
									describedBy: "pack-title",
									excalidraw: display.isNamed ? undefined : shelved.excalidraw,
									isNamed: display.isNamed,
									pack,
									size: "large",
								}),
								h.div.class("pack-hero__view").children(NamesToggle(h, {}), PreviewToggle(h, {})),
							),
						icons &&
							h.section
								.class("icons-grid")
								.attr("aria-labelledby", "pack-title")
								.children(
									Array.map(Array.take(icons, shownCount), (icon) =>
										h.lazy(
											PackCard,
											icon,
											feedback.copiedSlug === icon.slug,
											display.isNamed,
											display.preview,
										),
									),
								),
						errorMessage !== null
							? LoadFailure(h, {
									message: errorMessage,
									onRetry: PackPageMessage.ClickedRetry(),
									title: "Could not load the icons",
								})
							: !icons && LoadingTiles(h),
						pack &&
							icons &&
							errorMessage === null &&
							Math.min(icons.length, shownCount) < pack.count &&
							NearEndSentinel(h, {
								onNear: PackPageMessage.NearedEnd(),
								shownCount: Math.min(icons.length, shownCount),
							}),
					),
				),
				SiteFooter(h),
				ExportToast(h, {}),
			);
	},
});
