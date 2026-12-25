import { ExcalidrawScene } from "@sketchi/drawing/excalidraw";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";

import { readOnceWhileOpen, StudioRequestError } from "../projects/api-clients";

export const EXAMPLES = {
	"how-it-works": {
		blurb: "Read-only — pan and zoom, but nothing you change is saved.",
		title: "How Sketchi works",
	},
	"public-mindmap": {
		blurb: "Generated from a semantic nested topic hierarchy — pan and zoom to inspect it.",
		title: "Public mindmap generation",
	},
} as const;

export const ExampleId = Schema.Literals(["how-it-works", "public-mindmap"]);
export type ExampleId = typeof ExampleId.Type;

/** An example is drawn in the browser, by the engine this loads. */
export class ExampleDrawing extends Query.Service<ExampleDrawing>()("studio/ExampleDrawing", {
	...readOnceWhileOpen,
	args: { id: ExampleId },
	success: ExcalidrawScene,
	error: StudioRequestError,
}) {
	static readonly layer = this.toLayer(({ id }) =>
		Effect.tryPromise({
			try: () => import("./example-drawings").then(({ drawExample }) => drawExample(id)),
			catch: () => new StudioRequestError({ message: "This example could not be drawn." }),
		}),
	);
}
