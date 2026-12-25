import { Schema } from "effect";
import { Route } from "effect/ui";

export const PageRoute = Route.union({
	Playground: Route.make("/"),
	Projects: Route.make("/projects"),
	Project: Route.make("/projects/:projectId", { params: { projectId: Schema.String } }),
	Diagram: Route.make("/diagrams/:diagramId", { params: { diagramId: Schema.String } }),
	DiagramEdit: Route.make("/diagrams/:diagramId/edit", { params: { diagramId: Schema.String } }),
	Artifact: Route.make("/artifacts/:artifactId", { params: { artifactId: Schema.String } }),
	ArtifactEdit: Route.make("/artifacts/:artifactId/edit", {
		params: { artifactId: Schema.String },
	}),
	Example: Route.make("/examples/:exampleId", { params: { exampleId: Schema.String } }),
	ExportHarness: Route.make("/codemode-export-harness"),
	NotFound: Route.make("/*"),
});
export type PageRoute = typeof PageRoute.Type;

/** A page always opens from what is stored now, never from what it showed when it was left. */
export const routerOptions = { restore: false, routes: PageRoute };
