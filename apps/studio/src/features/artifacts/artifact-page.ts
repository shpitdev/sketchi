import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { PageRoute } from "@/app/page-route";
import { DrawingCanvas } from "@/components/lazy-drawing-canvas";
import { DrawingLoading, DrawingPage, StageError } from "@/components/drawing-page";
import { IconButton, IconLink } from "@/components/icon-action";
import { HeaderLink } from "@/components/studio-header";
import type { SvgIconName } from "@/components/svg-icon";
import { failureText } from "../projects/api-clients";
import { SaveAsProject } from "../projects/saved-projects";
import { artifactFileUrls, ArtifactReview } from "./artifact-review";

const SaveProgress = UiSchema.TaggedEnum({
	Idle: {},
	Saving: {},
	Saved: { projectId: Schema.String },
	Failed: { reason: Schema.String },
});

const ArtifactPageMessage = UiSchema.TaggedEnum({
	ClickedSave: {},
	FailedSave: { reason: Schema.String },
	SucceededSave: { projectId: Schema.String },
});

/** An action on the artifact, or its disabled button until there is one. */
const ArtifactLink = <M>(
	h: Html.H<M>,
	isLoaded: boolean,
	{
		href,
		icon,
		label,
	}: { readonly href: string; readonly icon: SvgIconName; readonly label: string },
) =>
	isLoaded ? IconLink(h, { href, icon, label }) : IconButton(h, { icon, label }).disabled(true);

/** Shows a drawing to anyone with its link. */
export const ArtifactPage = Html.component({
	name: "ArtifactPage",
	props: Schema.Struct({ artifactId: Schema.String }),
	model: Schema.Struct({ progress: SaveProgress }),
	message: ArtifactPageMessage,
	queries: {
		artifact: { query: ArtifactReview, args: ({ props }) => ({ artifactId: props.artifactId }) },
	},
})
	.make({
		init: () => ({ progress: SaveProgress.Idle() }),
		update: {
			ClickedSave: ($) =>
				$.set({ progress: SaveProgress.Saving() }).run(
					SaveAsProject.make({ artifactId: $.props.artifactId }).pipe(
						Command.match({
							onFailure: ({ message }) => ArtifactPageMessage.FailedSave({ reason: message }),
							onSuccess: (projectId) => ArtifactPageMessage.SucceededSave({ projectId }),
						}),
					),
				),
			FailedSave: (_, { reason }) => ({ progress: SaveProgress.Failed({ reason }) }),
			SucceededSave: (_, { projectId }) => ({ progress: SaveProgress.Saved({ projectId }) }),
		},
		view: (h, { progress }) => {
			const { artifact } = h.queries;
			const { artifactId } = h.props;
			const isLoaded = AsyncResult.isSuccess(artifact);
			const isSaving = progress._tag === "Saving";
			const source = isLoaded ? artifact.value.provenance?.sourceArtifactId : undefined;
			const urls = artifactFileUrls(artifactId);
			return DrawingPage(h, {
				route: [
					HeaderLink(h, PageRoute.Playground.href(), "Playground"),
					h.div.class("studio__icon-bar").children(
						source !== undefined &&
							IconLink(h, {
								href: PageRoute.Artifact.href({ params: { artifactId: source } }),
								icon: "review",
								label: "Source artifact",
							}),
						progress._tag === "Saved"
							? IconLink(h, {
									href: PageRoute.Project.href({ params: { projectId: progress.projectId } }),
									icon: "project",
									isPrimary: true,
									label: "Open project",
								})
							: IconButton(h, {
									icon: "save",
									isPrimary: true,
									label: isSaving ? "Saving…" : "Save to Studio",
								})
									.disabled(!isLoaded || isSaving)
									.on("click", ArtifactPageMessage.ClickedSave()),
						ArtifactLink(h, isLoaded, {
							href: PageRoute.ArtifactEdit.href({ params: { artifactId } }),
							icon: "edit",
							label: "Edit",
						}),
						ArtifactLink(h, isLoaded, {
							href: urls.scene,
							icon: "scene",
							label: "Scene file",
						}).attr("rel", "external"),
						ArtifactLink(h, isLoaded, {
							href: urls.drawing,
							icon: "drawing",
							label: "Drawing file",
						}).attr("download", `${artifactId}.excalidraw`),
					),
					progress._tag === "Saved" && h.span.class("studio__note").children("Saved to Studio"),
				],
				stage: [
					progress._tag === "Failed" && StageError(h, progress.reason),
					AsyncResult.match(artifact, {
						onInitial: () => DrawingLoading(h, "Loading artifact..."),
						onFailure: (failure) => StageError(h, failureText(failure)),
						onSuccess: ({ value: { drawing, title } }) =>
							DrawingCanvas(h, { drawing, isReadOnly: true, title }),
					}),
				],
			});
		},
	})
	.pipe(Component.provide([ArtifactReview.layer, SaveAsProject.layer]));
