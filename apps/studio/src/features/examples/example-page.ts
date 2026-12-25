import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { PageRoute } from "@/app/page-route";
import { DrawingCanvas } from "@/components/lazy-drawing-canvas";
import { DrawingLoading, DrawingPage, StageError } from "@/components/drawing-page";
import { HeaderLink } from "@/components/studio-header";
import { failureText } from "../projects/api-clients";
import { ExampleDrawing, ExampleId, EXAMPLES } from "./examples";

const playgroundLink = <M>(h: Html.H<M>) =>
	HeaderLink(h, PageRoute.Playground.href(), "Playground");

const DrawnExample = Html.component({
	name: "DrawnExample",
	props: Schema.Struct({ id: ExampleId }),
	model: Schema.Null,
	message: Schema.Never,
	queries: { drawing: { query: ExampleDrawing, args: ({ props }) => ({ id: props.id }) } },
})
	.make({
		init: () => null,
		update: ($) => $.model,
		view: (h) => {
			const { blurb, title } = EXAMPLES[h.props.id];
			return DrawingPage(h, {
				route: [h.span.class("studio__note").children(blurb), playgroundLink(h)],
				stage: [
					AsyncResult.match(h.queries.drawing, {
						onInitial: () => DrawingLoading(h, "Loading example..."),
						onFailure: (failure) => StageError(h, failureText(failure)),
						onSuccess: ({ value: drawing }) =>
							DrawingCanvas(h, { drawing, isReadOnly: true, title }),
					}),
				],
			});
		},
	})
	.pipe(Component.provide([ExampleDrawing.layer]));

export const ExamplePage = <M>(h: Html.H<M>, exampleId: string) =>
	Schema.is(ExampleId)(exampleId)
		? DrawnExample(h, { key: exampleId, props: { id: exampleId } })
		: DrawingPage(h, {
				route: [playgroundLink(h)],
				stage: [StageError(h, "That example doesn’t exist.")],
			});
