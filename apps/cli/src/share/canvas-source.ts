import type { ExcalidrawElement } from "@sketchi/drawing/excalidraw";
import { Predicate, Schema } from "effect";

const SOURCE_KEY = "sketchiSource";

const CanvasSource = Schema.Struct({
	diagramId: Schema.String,
	revision: Schema.Int,
});
export interface CanvasSource extends Schema.Schema.Type<typeof CanvasSource> {}

const isCanvasSource = Schema.is(CanvasSource);

/**
 * Marks every shared element with the record revision it was rendered from. Excalidraw keeps an
 * element's customData through browser edits and re-export, so pull can tell which render a
 * canvas started from.
 */
export function stampCanvasSource(artifact: unknown, source: CanvasSource): unknown {
	if (!Predicate.isObject(artifact) || !Array.isArray(artifact["elements"])) return artifact;
	return {
		...artifact,
		elements: artifact["elements"].map((element: unknown) => {
			if (!Predicate.isObject(element)) return element;
			const customData = Predicate.isObject(element["customData"]) ? element["customData"] : {};
			return { ...element, customData: { ...customData, [SOURCE_KEY]: source } };
		}),
	};
}

/** True only when some element carries a stamp and every stamp names this exact revision. */
export function canvasCameFrom(
	elements: ReadonlyArray<ExcalidrawElement>,
	source: CanvasSource,
): boolean {
	let stamped = false;
	for (const element of elements) {
		const customData = element["customData"];
		if (!Predicate.isObject(customData) || !(SOURCE_KEY in customData)) continue;
		const stamp = customData[SOURCE_KEY];
		if (
			!isCanvasSource(stamp) ||
			stamp.diagramId !== source.diagramId ||
			stamp.revision !== source.revision
		)
			return false;
		stamped = true;
	}
	return stamped;
}
