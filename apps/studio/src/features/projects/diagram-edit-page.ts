import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { DrawingLoading, DrawingPage, StageError } from "@/components/drawing-page";
import { LabelledIconButton } from "@/components/icon-action";
import { failureText } from "./api-clients";
import { EditableDiagram } from "./diagram-drawing";
import { DiagramEditor, KeepDrafts, SaveDrawing } from "./diagram-editor";

export const DiagramEditPage = Html.component({
	name: "DiagramEditPage",
	props: Schema.Struct({ diagramId: Schema.String }),
	model: Schema.Null,
	message: Schema.Never,
	queries: {
		diagram: { query: EditableDiagram, args: ({ props }) => ({ diagramId: props.diagramId }) },
	},
})
	.make({
		init: () => null,
		update: ($) => $.model,
		view: (h) => {
			const { diagram } = h.queries;
			if (AsyncResult.isSuccess(diagram)) return DiagramEditor(h, { props: diagram.value });
			return DrawingPage(h, {
				route: [
					h.div
						.class("studio__icon-bar")
						.children(LabelledIconButton(h, { icon: "save", label: "Save" }).disabled(true)),
				],
				stage: [
					AsyncResult.isFailure(diagram)
						? StageError(h, failureText(diagram))
						: DrawingLoading(h, "Loading diagram..."),
				],
			});
		},
	})
	.pipe(Component.provide([EditableDiagram.layer, KeepDrafts.layer, SaveDrawing.layer]));
