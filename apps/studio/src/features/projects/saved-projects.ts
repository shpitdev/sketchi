import { Effect, Schema } from "effect";
import { Command, Query } from "effect/ui";

import { orRequestError, readOnceWhileOpen, StudioApi, StudioRequestError } from "./api-clients";
import { StudioProjectDetails, StudioProjectSummary, StudioRecordIdSchema } from "./contracts";

export class SavedProjects extends Query.Service<SavedProjects>()("studio/SavedProjects", {
	...readOnceWhileOpen,
	success: Schema.Array(StudioProjectSummary),
	error: StudioRequestError,
}) {
	static readonly layer = this.toLayer(() =>
		Effect.flatMap(StudioApi, (api) => api.projects.list({})).pipe(
			Effect.map(({ projects }) => projects),
			orRequestError("Studio projects could not be loaded."),
		),
	);
}

export class SavedProject extends Query.Service<SavedProject>()("studio/SavedProject", {
	...readOnceWhileOpen,
	args: { projectId: Schema.String },
	success: StudioProjectDetails,
	error: StudioRequestError,
}) {
	static readonly layer = this.toLayer(({ projectId }) =>
		Effect.gen(function* () {
			const id = yield* Schema.decodeEffect(StudioRecordIdSchema)(projectId);
			const api = yield* StudioApi;
			const { details } = yield* api.projects.project({ params: { projectId: id } });
			return details;
		}).pipe(orRequestError("Studio project could not be loaded.")),
	);
}

/** Makes a project that holds an artifact, and gives its id. */
export class SaveAsProject extends Command.Service<SaveAsProject>()("studio/SaveAsProject", {
	args: { artifactId: Schema.String },
	success: StudioRecordIdSchema,
	error: StudioRequestError,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			StudioApi,
			(api) =>
				({ artifactId }) =>
					api.projects.create({ payload: { artifactId } }).pipe(
						Effect.map(({ project }) => project.id),
						orRequestError("Artifact could not be saved to Studio."),
					),
		),
	);
}
