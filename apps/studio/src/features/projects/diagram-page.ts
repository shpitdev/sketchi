import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { PageRoute } from "@/app/page-route";
import { DrawingCanvas } from "@/components/lazy-drawing-canvas";
import { DrawingLoading, DrawingPage, StageError } from "@/components/drawing-page";
import { IconLink } from "@/components/icon-action";
import { HeaderLink } from "@/components/studio-header";
import { failureText } from "./api-clients";
import { SavedDiagram } from "./diagram-drawing";

export const DiagramPage = Html.component({
	name: "DiagramPage",
	props: Schema.Struct({ diagramId: Schema.String }),
	model: Schema.Null,
	message: Schema.Never,
	queries: {
		diagram: { query: SavedDiagram, args: ({ props }) => ({ diagramId: props.diagramId }) },
	},
})
	.make({
		init: () => null,
		update: ($) => $.model,
		view: (h) => {
			const { diagram } = h.queries;
			const { diagramId } = h.props;
			const isLoaded = AsyncResult.isSuccess(diagram);
			return DrawingPage(h, {
				route: [
					isLoaded &&
						HeaderLink(
							h,
							PageRoute.Project.href({ params: { projectId: diagram.value.projectId } }),
							"Project",
						),
					HeaderLink(h, PageRoute.Projects.href(), "Projects"),
					isLoaded &&
						h.div.class("studio__icon-bar").children(
							IconLink(h, {
								href: PageRoute.DiagramEdit.href({ params: { diagramId } }),
								icon: "edit",
								label: "Edit",
							}),
						),
				],
				stage: [
					AsyncResult.match(diagram, {
						onInitial: () => DrawingLoading(h, "Loading diagram..."),
						onFailure: (failure) => StageError(h, failureText(failure)),
						onSuccess: ({ value: { drawing, title } }) =>
							DrawingCanvas(h, { drawing, isReadOnly: true, title }),
					}),
				],
			});
		},
	})
	.pipe(Component.provide([SavedDiagram.layer]));
