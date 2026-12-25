import { ExcalidrawScene } from "@sketchi/drawing/excalidraw";
import { Effect, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { PageRoute } from "@/app/page-route";
import { DrawingCanvas } from "@/components/lazy-drawing-canvas";
import { DrawingLoading, DrawingPage, StageError } from "@/components/drawing-page";
import { IconButton, IconLink } from "@/components/icon-action";
import { HeaderLink } from "@/components/studio-header";
import { failureText } from "../projects/api-clients";
import { isSameDrawing } from "../projects/diagram-drawing";
import { DownloadDrawing } from "../projects/download-drawing";
import { artifactFileUrls, ArtifactReview } from "./artifact-review";

const ArtifactEditorMessage = UiSchema.TaggedEnum({
	ChangedDrawing: { drawing: ExcalidrawScene },
	ClickedDownload: {},
	ConfirmedLeaving: { attempt: Router.Attempt },
	StoppedLeaving: { attempt: Router.Attempt },
});

const AskToLeave = Command.make(
	"AskToLeave",
	{ args: { attempt: Router.Attempt } },
	({ attempt }) =>
		Effect.sync(() =>
			confirm("Leave this page? Changes you haven't downloaded will be lost.")
				? ArtifactEditorMessage.ConfirmedLeaving({ attempt })
				: Component.noop,
		),
);

const viewLink = <M>(h: Html.H<M>, artifactId: string) =>
	HeaderLink(h, PageRoute.Artifact.href({ params: { artifactId } }), "View");

/** Edits a copy of an artifact. The copy is kept only by downloading it. */
const ArtifactEditor = Html.component({
	name: "ArtifactEditor",
	props: Schema.Struct({
		artifactId: Schema.String,
		drawing: ExcalidrawScene,
		title: Schema.String,
	}),
	model: Schema.Struct({
		isEdited: Schema.Boolean,
		isLeaving: Schema.Boolean,
		latest: Schema.NullOr(ExcalidrawScene),
		/** What the canvas reported once it had opened the artifact. */
		opened: Schema.NullOr(ExcalidrawScene),
	}),
	message: ArtifactEditorMessage,
}).make({
	init: () => ({ isEdited: false, isLeaving: false, latest: null, opened: null }),
	update: {
		ChangedDrawing: ($, { drawing }) => {
			const { opened } = $.model;
			const isEdited = opened !== null && !isSameDrawing(drawing, opened);
			return $.evolve({ isEdited, latest: drawing, opened: opened ?? drawing });
		},
		ClickedDownload: ($) =>
			$.model.latest
				? $.run(
						DownloadDrawing.make({
							drawing: $.model.latest,
							name: $.props.artifactId,
						}),
					)
				: $.model,
		ConfirmedLeaving: ($, { attempt }) =>
			$.evolve({ isLeaving: true }).run(Router.Retry.make({ attempt }).pipe(Command.asNoop)),
		StoppedLeaving: ($, { attempt }) => $.run(AskToLeave.make({ attempt })),
	},
	subscriptions: ({ model }) => [
		model.isEdited &&
			!model.isLeaving &&
			Router.blocked("edits", (attempt) => ArtifactEditorMessage.StoppedLeaving({ attempt })),
	],
	view: (h, { isEdited }) => {
		const { artifactId, drawing, title } = h.props;
		const urls = artifactFileUrls(artifactId);
		return DrawingPage(h, {
			route: [
				viewLink(h, artifactId),
				h.div.class("studio__icon-bar").children(
					IconLink(h, { href: urls.scene, icon: "scene", label: "Scene file" }).attr(
						"rel",
						"external",
					),
					IconLink(h, {
						href: urls.drawing,
						icon: "download",
						isPrimary: isEdited,
						label: isEdited ? "Download changes" : "Drawing file",
					})
						.attr("download", `${artifactId}.excalidraw`)
						.on("click", () => (isEdited ? ArtifactEditorMessage.ClickedDownload() : undefined), {
							preventDefault: true,
						}),
				),
			],
			stage: [
				DrawingCanvas(h, {
					drawing,
					isReadOnly: false,
					onChanged: (drawing) => ArtifactEditorMessage.ChangedDrawing({ drawing }),
					title,
				}),
			],
		});
	},
});

export const ArtifactEditPage = Html.component({
	name: "ArtifactEditPage",
	props: Schema.Struct({ artifactId: Schema.String }),
	model: Schema.Null,
	message: Schema.Never,
	queries: {
		artifact: { query: ArtifactReview, args: ({ props }) => ({ artifactId: props.artifactId }) },
	},
})
	.make({
		init: () => null,
		update: ($) => $.model,
		view: (h) => {
			const { artifact } = h.queries;
			const { artifactId } = h.props;
			if (AsyncResult.isSuccess(artifact)) {
				const { drawing, title } = artifact.value;
				return ArtifactEditor(h, { props: { artifactId, drawing, title } });
			}
			return DrawingPage(h, {
				route: [
					viewLink(h, artifactId),
					h.div
						.class("studio__icon-bar")
						.children(IconButton(h, { icon: "download", label: "Drawing file" }).disabled(true)),
				],
				stage: [
					AsyncResult.isFailure(artifact)
						? StageError(h, failureText(artifact))
						: DrawingLoading(h, "Loading artifact..."),
				],
			});
		},
	})
	.pipe(Component.provide([ArtifactReview.layer]));
