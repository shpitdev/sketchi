import type { ExcalidrawElement } from "@sketchi/drawing/excalidraw";
import { Schema } from "effect";

const Point = Schema.Tuple([Schema.Finite, Schema.Finite]);
export type Point = typeof Point.Type;

const Arrowhead = Schema.optionalKey(Schema.NullOr(Schema.String));

/** The converted Excalidraw fields this editor paints. */
const DrawnElement = Schema.Struct({
	id: Schema.String,
	type: Schema.String,
	x: Schema.Finite,
	y: Schema.Finite,
	width: Schema.Finite,
	height: Schema.Finite,
	backgroundColor: Schema.String,
	opacity: Schema.Finite,
	roughness: Schema.Finite,
	roundness: Schema.NullOr(
		Schema.Struct({ type: Schema.Finite, value: Schema.optionalKey(Schema.Finite) }),
	),
	seed: Schema.Finite,
	strokeColor: Schema.String,
	strokeStyle: Schema.Literals(["dashed", "dotted", "solid"]),
	strokeWidth: Schema.Finite,
	elbowed: Schema.optionalKey(Schema.Boolean),
	endArrowhead: Arrowhead,
	fileId: Schema.optionalKey(Schema.String),
	frameId: Schema.optionalKey(Schema.NullOr(Schema.String)),
	fontFamily: Schema.optionalKey(Schema.Finite),
	fontSize: Schema.optionalKey(Schema.Finite),
	lineHeight: Schema.optionalKey(Schema.Finite),
	name: Schema.optionalKey(Schema.NullOr(Schema.String)),
	points: Schema.optionalKey(Schema.Array(Point)),
	startArrowhead: Arrowhead,
	text: Schema.optionalKey(Schema.String),
	textAlign: Schema.optionalKey(Schema.Literals(["center", "left", "right"])),
});
export interface DrawnElement extends Schema.Schema.Type<typeof DrawnElement> {}

const isDrawnElement = Schema.is(DrawnElement);

const drawnBefore = new Map<string, { readonly drawn: DrawnElement; readonly source: string }>();

/** Returns the same object for an element whose drawing did not change, so its view is not rebuilt. */
export function drawnElements(elements: readonly ExcalidrawElement[]): DrawnElement[] {
	return elements.flatMap((element) => {
		const source = JSON.stringify(element);
		const before = drawnBefore.get(element.id);
		if (before?.source === source) return [before.drawn];
		if (!isDrawnElement(element)) return [];
		drawnBefore.set(element.id, { drawn: element, source });
		return [element];
	});
}
