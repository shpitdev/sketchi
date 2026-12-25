import { Layer, Schema } from "effect";
import { Component, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { ArtifactEditPage } from "@/features/artifacts/artifact-edit-page";
import { ArtifactPage } from "@/features/artifacts/artifact-page";
import { DownloadSvg } from "@/features/artifacts/download-svg";
import { AskSketchi, Conversation } from "@/features/chat/conversation";
import { PlaygroundPage } from "@/features/chat/playground-page";
import { ExamplePage } from "@/features/examples/example-page";
import { ArtifactsApi, StudioApi } from "@/features/projects/api-clients";
import { DiagramEditPage } from "@/features/projects/diagram-edit-page";
import { DiagramPage } from "@/features/projects/diagram-page";
import { ProjectPage } from "@/features/projects/project-page";
import { ProjectsPage } from "@/features/projects/projects-page";
import { ExportHarnessPage } from "@/features/render/export-harness-page";
import { NotFoundPage } from "./not-found-page";
import { PageRoute } from "./page-route";

const StudioAppMessage = UiSchema.TaggedEnum({ ChangedRoute: { route: PageRoute } });

export const StudioApp = Html.component({
	name: "StudioApp",
	props: Schema.Struct({ route: PageRoute }),
	model: Schema.Struct({ route: PageRoute }),
	message: StudioAppMessage,
})
	.make({
		init: ($) => ({ route: $.props.route }),
		update: { ChangedRoute: (_, { route }) => ({ route }) },
		subscriptions: ({ model }) => [
			Router.subscription(PageRoute, model.route, (route) =>
				StudioAppMessage.ChangedRoute({ route }),
			),
		],
		view: (h, { route }) => {
			const key = PageRoute.printPath(route);
			return PageRoute.match(route, {
				Playground: () => PlaygroundPage(h, {}),
				Projects: () => ProjectsPage(h, {}),
				Project: ({ params }) => ProjectPage(h, { key, props: params }),
				Diagram: ({ params }) => DiagramPage(h, { key, props: params }),
				DiagramEdit: ({ params }) => DiagramEditPage(h, { key, props: params }),
				Artifact: ({ params }) => ArtifactPage(h, { key, props: params }),
				ArtifactEdit: ({ params }) => ArtifactEditPage(h, { key, props: params }),
				Example: ({ params }) => ExamplePage(h, params.exampleId),
				ExportHarness: () => ExportHarnessPage(h, {}),
				NotFound: () => NotFoundPage(h),
			});
		},
	})
	.pipe(
		Component.provide([
			Conversation,
			Layer.mergeAll(AskSketchi.layer, DownloadSvg.layer).pipe(
				Layer.provideMerge(Layer.mergeAll(ArtifactsApi.layer, StudioApi.layer)),
			),
		]),
	);
