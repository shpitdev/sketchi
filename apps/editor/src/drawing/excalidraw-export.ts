import {
	convertSceneToExcalidraw,
	createExcalidrawFile,
	type ExcalidrawElement,
	reindexExcalidrawElements,
} from "@sketchi/drawing/excalidraw";
import { Predicate, Schema } from "effect";

import { labelOf, withFrameMembers } from "./canvas-edits";
import type { EditableCanvas } from "./editable-canvas";
import { selectable } from "./hit-test";

type ConvertedScene = ReturnType<typeof convertSceneToExcalidraw>;

/** Tells Excalidraw which line breaks are only wrapping, so it wraps the words afresh when edited. */
function withSourceTexts(canvas: EditableCanvas, scene: ConvertedScene): ConvertedScene {
	const sources = new Map(
		canvas.elements.flatMap((element) =>
			element.type === "text" && element.sourceText !== undefined
				? [[element.id, element.sourceText] as const]
				: [],
		),
	);
	if (sources.size === 0) return scene;
	return {
		...scene,
		elements: scene.elements.map((element) => {
			const originalText = sources.get(element.id);
			if (originalText === undefined) return element;
			// A free text that sizes itself would unwrap to one line when edited.
			return { ...element, originalText, ...(element.containerId ? {} : { autoResize: false }) };
		}),
	};
}

const converted = new WeakMap<EditableCanvas, ConvertedScene>();

export function excalidrawScene(canvas: EditableCanvas): ConvertedScene {
	const known = converted.get(canvas);
	if (known) return known;
	const scene = withSourceTexts(canvas, convertSceneToExcalidraw(canvas));
	converted.set(canvas, scene);
	return scene;
}

export const excalidrawFileText = (canvas: EditableCanvas): string =>
	JSON.stringify(createExcalidrawFile(excalidrawScene(canvas)), null, 2);

const isReference = Schema.is(Schema.Struct({ id: Schema.String }));
const isBinding = Schema.is(Schema.Struct({ elementId: Schema.String }));

/** Drops references to elements outside the copy; Excalidraw would keep them pointing at nothing. */
function selfContained(element: ExcalidrawElement, copied: ReadonlySet<string>): ExcalidrawElement {
	const binding = (value: unknown) =>
		isBinding(value) && copied.has(value.elementId) ? value : null;
	const bound = element["boundElements"];
	const { containerId, frameId } = element;
	return {
		...element,
		boundElements: Array.isArray(bound)
			? bound.filter((reference) => isReference(reference) && copied.has(reference.id))
			: null,
		frameId: Predicate.isString(frameId) && copied.has(frameId) ? frameId : null,
		...("startBinding" in element
			? {
					startBinding: binding(element["startBinding"]),
					endBinding: binding(element["endBinding"]),
				}
			: {}),
		...(Predicate.isString(containerId) && !copied.has(containerId) ? { containerId: null } : {}),
	};
}

const NODE_PART_GROUP = /:(?:logo|shape)$/u;

/** The drawing element a converted element came from; logos, outlines and labels come from their shape. */
function sourceIds(canvas: EditableCanvas): (element: ExcalidrawElement) => string {
	const ids = new Set(canvas.elements.map(({ id }) => id));
	const icons = canvas.elements.filter(({ type }) => type === "icon");
	return (element) => {
		if (ids.has(element.id)) return element.id;
		const { containerId, frameId, groupIds } = element;
		if (Predicate.isString(containerId)) return containerId;
		const partOf = Array.isArray(groupIds)
			? groupIds.filter(Predicate.isString).find((group) => NODE_PART_GROUP.test(group))
			: undefined;
		if (partOf !== undefined) return partOf.replace(NODE_PART_GROUP, "");
		const icon = icons.find(({ id }) => element.id.startsWith(id.replaceAll(/[^\w-]/gu, "-")));
		return icon?.id ?? (Predicate.isString(frameId) ? frameId : element.id);
	};
}

export interface ExcalidrawClipboard {
	readonly count: number;
	readonly text: string;
}

/** What Excalidraw itself puts on the clipboard, so a paste there makes native, editable elements. */
export function excalidrawClipboard(
	canvas: EditableCanvas,
	selection: ReadonlySet<string>,
): ExcalidrawClipboard {
	const wanted = withFrameMembers(canvas, selection);
	const picked = selectable(canvas).filter(({ id }) => wanted.size === 0 || wanted.has(id));
	const kept = new Set(
		picked.flatMap(({ id }) => {
			const label = labelOf(canvas, id);
			return label ? [id, label.id] : [id];
		}),
	);
	// Converted alone, a copy would lose the arrows' real ends, so take parts of the whole scene.
	const scene = excalidrawScene(canvas);
	const sourceId = sourceIds(canvas);
	const sources = scene.elements.filter((element) => kept.has(sourceId(element)));
	const copied = new Set(sources.map(({ id }) => id));
	const elements = sources.map((element) => selfContained(element, copied));
	reindexExcalidrawElements(elements);
	const files = Object.fromEntries(
		elements.flatMap(({ fileId }) =>
			Predicate.isString(fileId) && scene.files[fileId] ? [[fileId, scene.files[fileId]]] : [],
		),
	);
	return {
		count: picked.length,
		text: JSON.stringify({ type: "excalidraw/clipboard", elements, files }),
	};
}
