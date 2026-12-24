import { Effect, Schema } from "effect";
import { HttpClient } from "effect/http";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";

import { ICONS_SITE_URL } from "../../shared/site";
import { IconQueryError } from "../browser/query";
import { AddToExcalidrawLink, PullRequestLink } from "./excalidraw-links";
import { findPack, iconCount, packPagePath, packPreviewImagePath } from "./packs";
import {
	AUTHOR_NAME_MAX_LENGTH,
	parseXHandle,
	PublishResult,
	WEBSITE_MAX_LENGTH,
} from "./publication";
import { publishPack } from "./publication-client";

const Attribution = Schema.Struct({
	authorName: Schema.String,
	website: Schema.String,
	xHandle: Schema.String,
});

class PublishPack extends Command.Service<PublishPack>()("icons/PublishPack", {
	args: { attribution: Attribution, packId: Schema.String },
	success: PublishResult,
	error: IconQueryError,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			HttpClient.HttpClient,
			(client) =>
				({ attribution, packId }) =>
					publishPack(packId, attribution).pipe(
						Effect.provideService(HttpClient.HttpClient, client),
						Effect.mapError(
							(error) =>
								new IconQueryError({
									message: error instanceof Error ? error.message : "Publishing failed.",
								}),
						),
					),
		),
	);
}

const PublishPackFormMessage = UiSchema.TaggedEnum({
	ChangedName: { value: Schema.String },
	ChangedHandle: { value: Schema.String },
	LeftHandle: {},
	ChangedWebsite: { value: Schema.String },
	SubmittedForm: {},
	FinishedPublishing: { result: PublishResult },
	FailedPublishing: { message: Schema.String },
});

const PublishPackFormEvents = UiSchema.TaggedEnum({ Published: {} });

const NameField = Html.ref("PublishAuthorName", "input");

/** `null` when it is not a handle or a link to a profile, or already reads as the bare handle. */
function bareHandle(value: string): string | null {
	const parsed = parseXHandle(value);
	return parsed.ok && parsed.handle !== value ? parsed.handle : null;
}

export const PublishPackForm = Html.component({
	name: "PublishPackForm",
	props: Schema.Struct({ iconCount: Schema.Number, packId: Schema.String }),
	model: Schema.Struct({
		...Attribution.fields,
		errorMessage: Schema.NullOr(Schema.String),
		isPublishing: Schema.Boolean,
		result: Schema.NullOr(PublishResult),
	}),
	message: PublishPackFormMessage,
	events: PublishPackFormEvents,
	restore: false,
})
	.make({
		init: ($) =>
			$.set({
				authorName: "",
				errorMessage: null,
				isPublishing: false,
				result: null,
				website: `${ICONS_SITE_URL}${packPagePath($.props.packId)}`,
				xHandle: "",
			}).run(HtmlCommand.Focus.make({ ref: NameField }).pipe(Command.asNoop)),
		update: {
			ChangedName: ($, { value }) => $.evolve({ authorName: value }),
			ChangedHandle: ($, { value }) => $.evolve({ xHandle: value }),
			LeftHandle: ($) => $.evolve({ xHandle: (value) => bareHandle(value) ?? value }),
			ChangedWebsite: ($, { value }) => $.evolve({ website: value }),
			SubmittedForm: ($) => {
				const { authorName, isPublishing, website, xHandle } = $.model;
				if (isPublishing) return $.model;
				return $.evolve({ isPublishing: true }).run(
					PublishPack.make({
						attribution: { authorName, website, xHandle },
						packId: $.props.packId,
					}).pipe(
						Command.match({
							onFailure: ({ message }) => PublishPackFormMessage.FailedPublishing({ message }),
							onSuccess: (result) => PublishPackFormMessage.FinishedPublishing({ result }),
						}),
					),
				);
			},
			FinishedPublishing: ($, { result }) =>
				$.evolve({ isPublishing: false, result }).emit(PublishPackFormEvents.Published()),
			FailedPublishing: ($, { message }) =>
				$.evolve({ errorMessage: message, isPublishing: false }),
		},
		view: (h, model) => {
			const { packId } = h.props;
			const listing = findPack(packId)?.excalidrawListing;
			if (!listing) return h.div();
			if (model.result) {
				const { installUrl, pullRequestUrl } = model.result;
				return h.div.class("pack-publish").children(
					h.p.class("pack-publish__status").children(`${listing.name} is submitted.`),
					h.div
						.class("pack-actions")
						.attr("data-size", "large")
						.children(
							installUrl &&
								AddToExcalidrawLink(h, { href: installUrl, isCompact: false }).class(
									"pack-actions__primary",
								),
							PullRequestLink(h, {
								isCompact: false,
								pullRequest: { state: "open", url: pullRequestUrl },
							}),
						),
				);
			}
			return h.form
				.class("pack-publish")
				.on("submit", PublishPackFormMessage.SubmittedForm(), { preventDefault: true })
				.children(
					h.p
						.class("pack-publish__note")
						.children("Excalidraw opens a public pull request on GitHub with you as the author."),
					h.img
						.class("pack-publish__preview")
						.attrs({ alt: `${listing.name} preview`, src: packPreviewImagePath(packId) }),
					h.dl
						.class("pack-publish__listing")
						.children(
							h.dt("Library"),
							h.dd(`${listing.name} · ${iconCount(h.props.iconCount)}`),
							h.dt("Description"),
							h.dd(listing.description),
						),
					h.label.class("pack-publish__field").children(
						"Your name",
						h.input
							.ref(NameField)
							.attrs({
								autocomplete: "name",
								maxlength: `${AUTHOR_NAME_MAX_LENGTH}`,
								required: "",
							})
							.value(model.authorName)
							.on("input", ({ value }) => PublishPackFormMessage.ChangedName({ value })),
					),
					h.label.class("pack-publish__field").children(
						"X handle (optional)",
						h.input
							.attr("spellcheck", "false")
							.value(model.xHandle)
							.on("input", ({ value }) => PublishPackFormMessage.ChangedHandle({ value }))
							.on("blur", PublishPackFormMessage.LeftHandle())
							.on(
								"paste",
								({ text }) => {
									const value = model.xHandle === "" ? bareHandle(text) : null;
									return value === null
										? undefined
										: PublishPackFormMessage.ChangedHandle({ value });
								},
								{ preventDefault: true },
							),
					),
					h.label.class("pack-publish__field").children(
						"Website (optional)",
						h.input
							.attrs({ maxlength: `${WEBSITE_MAX_LENGTH}`, type: "url" })
							.value(model.website)
							.on("input", ({ value }) => PublishPackFormMessage.ChangedWebsite({ value })),
					),
					model.errorMessage !== null &&
						h.p.class("pack-publish__error").attr("role", "alert").children(model.errorMessage),
					h.button
						.class("pack-publish__submit")
						.attr("type", "submit")
						.disabled(model.isPublishing)
						.children(model.isPublishing ? "Publishing…" : "Publish"),
				);
		},
	})
	.pipe(Component.provide(PublishPack.layer));
