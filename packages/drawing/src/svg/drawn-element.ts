import { Schema } from "effect";

import type { ExcalidrawElement } from "../excalidraw/scene";

const Point = Schema.Tuple([Schema.Finite, Schema.Finite]);
export type Point = typeof Point.Type;

const Arrowhead = Schema.optionalKey(Schema.NullOr(Schema.String));

const ImageCrop = Schema.Struct({
	x: Schema.Finite,
	y: Schema.Finite,
	width: Schema.Finite,
	height: Schema.Finite,
	naturalWidth: Schema.Finite,
	naturalHeight: Schema.Finite,
});

/** The Excalidraw fields that change what is painted. */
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
	angle: Schema.optionalKey(Schema.Finite),
	boundElements: Schema.optionalKey(
		Schema.NullOr(Schema.Array(Schema.Struct({ id: Schema.String, type: Schema.String }))),
	),
	containerId: Schema.optionalKey(Schema.NullOr(Schema.String)),
	crop: Schema.optionalKey(Schema.NullOr(ImageCrop)),
	elbowed: Schema.optionalKey(Schema.Boolean),
	endArrowhead: Arrowhead,
	fileId: Schema.optionalKey(Schema.String),
	fillStyle: Schema.optionalKey(Schema.String),
	frameId: Schema.optionalKey(Schema.NullOr(Schema.String)),
	fontFamily: Schema.optionalKey(Schema.Finite),
	fontSize: Schema.optionalKey(Schema.Finite),
	labelPosition: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
	lineHeight: Schema.optionalKey(Schema.Finite),
	name: Schema.optionalKey(Schema.NullOr(Schema.String)),
	points: Schema.optionalKey(Schema.Array(Point)),
	pressures: Schema.optionalKey(Schema.Array(Schema.Finite)),
	scale: Schema.optionalKey(Point),
	simulatePressure: Schema.optionalKey(Schema.Boolean),
	startArrowhead: Arrowhead,
	text: Schema.optionalKey(Schema.String),
	textAlign: Schema.optionalKey(Schema.Literals(["center", "left", "right"])),
});
export interface DrawnElement extends Schema.Schema.Type<typeof DrawnElement> {}

export const isDrawnElement = Schema.is(DrawnElement);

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
