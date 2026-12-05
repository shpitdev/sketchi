import { Array } from "effect";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useAtomValue } from "@effect/atom-react";
import { AsyncResult } from "effect/reactivity";
import { projectQuery, resourceError } from "@/features/projects/client";

import { IconActionBar, IconRouteLink } from "@/components/icon-action";
import { StudioHeader } from "@/components/studio-header";

export const Route = createFileRoute("/projects_/$projectId")({
	component: ProjectRoute,
});

function ProjectRoute() {
	const { projectId } = Route.useParams();
	const state = useAtomValue(projectQuery(projectId));
	return (
		<main className="studio-workspace">
			<StudioHeader className="studio-header--ruled">
				<Link className="studio-header__link" to="/projects">
					Projects
				</Link>
				<Link className="studio-header__link" to="/">
					Playground
				</Link>
			</StudioHeader>

			<section className="studio-workspace__body">
				{AsyncResult.isInitial(state) ? (
					<p className="studio-workspace__message">Loading project...</p>
				) : null}
				{AsyncResult.isFailure(state) ? (
					<p className="studio-workspace__message studio-workspace__message--error">
						{resourceError(state, "Studio project could not be loaded.")}
					</p>
				) : null}
				{AsyncResult.isSuccess(state) ? (
					<>
						<div className="studio-workspace__intro">
							<h1 className="studio-workspace__title">{state.value.details.project.title}</h1>
						</div>

						<div className="studio-workspace__grid">
							{Array.map(state.value.details.diagrams, (diagram) => (
								<article className="studio-project-row" key={diagram.id}>
									<div className="studio-project-row__content">
										<h2>{diagram.title}</h2>
										<p>{diagram.source.kind}</p>
									</div>
									<div className="studio-project-row__actions">
										<Link
											className="studio__artifact-link"
											params={{ diagramId: diagram.id }}
											to="/diagrams/$diagramId"
										>
											View
										</Link>
										<IconActionBar>
											<IconRouteLink
												icon="edit"
												label="Edit"
												params={{ diagramId: diagram.id }}
												to="/diagrams/$diagramId/edit"
											/>
										</IconActionBar>
									</div>
								</article>
							))}
						</div>
					</>
				) : null}
			</section>
		</main>
	);
}
