import type { CanonicalDiagram } from "@sketchi/diagrams/family-registry";
import type { CanvasSpec } from "@sketchi/drawing";
import { Predicate } from "effect";

import { type EditableCanvas, withWrappedText } from "../drawing/editable-canvas";

function textsIn(value: unknown): string[] {
	if (Predicate.isString(value)) return [value];
	return Predicate.isObjectOrArray(value) ? Object.values(value).flatMap(textsIn) : [];
}

const withoutSpaces = (text: string) => text.replaceAll(/\s+/gu, "");

/** Joins the lines that together spell one text of the document; other breaks were meant. */
function unwrapped(text: string, written: ReadonlyMap<string, string>): string {
	const lines = text.split("\n");
	const joined: string[] = [];
	for (let start = 0; start < lines.length;) {
		let end = lines.length;
		let whole: string | undefined;
		for (; end > start + 1 && whole === undefined; end -= 1) {
			if (lines[start] === "" || lines[end - 1] === "") continue;
			whole = written.get(withoutSpaces(lines.slice(start, end).join("")));
			if (whole !== undefined) break;
		}
		joined.push(whole ?? lines[start]!);
		start = whole === undefined ? start + 1 : end;
	}
	return joined.join("\n");
}

/** Rendered samples carry only wrapped text, so look up in the document what each label says. */
export function withSourceTexts(canvas: CanvasSpec, diagram: CanonicalDiagram): EditableCanvas {
	const written = new Map(textsIn(diagram).map((text) => [withoutSpaces(text), text]));
	return {
		...canvas,
		elements: canvas.elements.map((element) =>
			element.type === "text" && element.text.includes("\n")
				? withWrappedText(element, element.text, unwrapped(element.text, written))
				: element,
		),
	};
}
