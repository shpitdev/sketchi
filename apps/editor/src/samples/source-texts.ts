import type { CanonicalDiagram } from "@sketchi/diagrams/family-registry";
import type { DrawingScene } from "@sketchi/editor-surface/scene-editor";
import { Predicate } from "effect";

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

/**
 * Rendered samples carry only wrapped text, so look up in the document what each label says.
 * Excalidraw then wraps those words afresh when one is edited.
 */
export function withSourceTexts(scene: DrawingScene, diagram: CanonicalDiagram): DrawingScene {
	const written = new Map(textsIn(diagram).map((text) => [withoutSpaces(text), text]));
	return {
		...scene,
		elements: scene.elements.map((element) => {
			const { containerId, text } = element;
			if (!Predicate.isString(text) || !text.includes("\n")) return element;
			const originalText = unwrapped(text, written);
			if (originalText === text) return element;
			// A free text that sizes itself would unwrap to one line when edited.
			return { ...element, originalText, ...(containerId ? {} : { autoResize: false }) };
		}),
	};
}
