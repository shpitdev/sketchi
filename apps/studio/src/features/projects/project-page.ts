import { Array as Arr, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { PageRoute } from "@/app/page-route";
import { IconLink } from "@/components/icon-action";
import { HeaderLink, StudioHeader } from "@/components/studio-header";
import { failureText } from "./api-clients";
import type { StudioDiagramSummary } from "./contracts";
import { SavedProject } from "./saved-projects";

const DiagramRow = <M>(h: Html.H<M>, { id, source, title }: StudioDiagramSummary) =>
	h.article
		.class("studio-project-row")
		.key(id)
		.children(
			h.div.class("studio-project-row__content").children(h.h2(title), h.p(source.kind)),
			h.div.class("studio-project-row__actions").children(
				h.a
					.class("studio__artifact-link")
					.attr("href", PageRoute.Diagram.href({ params: { diagramId: id } }))
					.children("View"),
				IconLink(h, {
					href: PageRoute.DiagramEdit.href({ params: { diagramId: id } }),
					icon: "edit",
					label: "Edit",
				}),
			),
		);

export const ProjectPage = Html.component({
	name: "ProjectPage",
	props: Schema.Struct({ projectId: Schema.String }),
	model: Schema.Null,
	message: Schema.Never,
	queries: {
		project: { query: SavedProject, args: ({ props }) => ({ projectId: props.projectId }) },
	},
})
	.make({
		init: () => null,
		update: ($) => $.model,
		view: (h) =>
			h.main.class("studio-workspace").children(
				StudioHeader(h, {
					isRuled: true,
					route: [
						HeaderLink(h, PageRoute.Projects.href(), "Projects"),
						HeaderLink(h, PageRoute.Playground.href(), "Playground"),
					],
				}),
				h.section.class("studio-workspace__body").children(
					AsyncResult.match(h.queries.project, {
						onInitial: () => h.p.class("studio-workspace__message").children("Loading project..."),
						onFailure: (failure) =>
							h.p
								.class("studio-workspace__message studio-workspace__message--error")
								.children(failureText(failure)),
						onSuccess: ({ value: { diagrams, project } }) => [
							h.div
								.class("studio-workspace__intro")
								.children(h.h1.class("studio-workspace__title").children(project.title)),
							h.div
								.class("studio-workspace__grid")
								.children(Arr.map(diagrams, (diagram) => DiagramRow(h, diagram))),
						],
					}),
				),
			),
	})
	.pipe(Component.provide([SavedProject.layer]));
