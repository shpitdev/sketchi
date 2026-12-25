import { Array as Arr, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { PageRoute } from "@/app/page-route";
import { HeaderLink, StudioHeader } from "@/components/studio-header";
import { failureText } from "./api-clients";
import type { StudioProjectSummary } from "./contracts";
import { SavedProjects } from "./saved-projects";

const ProjectRow = <M>(
	h: Html.H<M>,
	{ diagramCount, id, primaryDiagramId, title }: StudioProjectSummary,
) =>
	h.article
		.class("studio-project-row")
		.key(id)
		.children(
			h.div
				.class("studio-project-row__content")
				.children(
					h.h2(title),
					h.p(`${diagramCount} ${diagramCount === 1 ? "diagram" : "diagrams"}`),
				),
			h.div.class("studio-project-row__actions").children(
				primaryDiagramId !== undefined &&
					h.a
						.class("studio__artifact-link")
						.attr("href", PageRoute.Diagram.href({ params: { diagramId: primaryDiagramId } }))
						.children("Diagram"),
				h.a
					.class("studio__artifact-link")
					.attr("href", PageRoute.Project.href({ params: { projectId: id } }))
					.children("Project"),
			),
		);

export const ProjectsPage = Html.component({
	name: "ProjectsPage",
	model: Schema.Null,
	message: Schema.Never,
	queries: { projects: { query: SavedProjects, args: () => ({}) } },
})
	.make({
		init: () => null,
		update: ($) => $.model,
		view: (h) =>
			h.main.class("studio-workspace").children(
				StudioHeader(h, {
					isRuled: true,
					route: [HeaderLink(h, PageRoute.Playground.href(), "Playground")],
				}),
				h.section.class("studio-workspace__body").children(
					h.div
						.class("studio-workspace__intro")
						.children(h.h1.class("studio-workspace__title").children("Projects")),
					AsyncResult.match(h.queries.projects, {
						onInitial: () => h.p.class("studio-workspace__message").children("Loading projects..."),
						onFailure: (failure) =>
							h.p
								.class("studio-workspace__message studio-workspace__message--error")
								.children(failureText(failure)),
						onSuccess: ({ value: projects }) =>
							projects.length === 0
								? h.div
										.class("studio-workspace__empty")
										.children(
											h.p("No saved projects yet."),
											h.a
												.class("studio__artifact-link")
												.attr("href", PageRoute.Playground.href())
												.children("Open Playground"),
										)
								: h.div
										.class("studio-workspace__grid")
										.children(Arr.map(projects, (project) => ProjectRow(h, project))),
					}),
				),
			),
	})
	.pipe(Component.provide([SavedProjects.layer]));
