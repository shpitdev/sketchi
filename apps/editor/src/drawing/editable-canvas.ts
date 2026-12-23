import {
	CanvasConnectorElement,
	CanvasFrameElement,
	CanvasIconElement,
	CanvasLineElement,
	CanvasShapeElement,
	CanvasSpec,
	CanvasTextElement,
} from "@sketchi/drawing";
import { Schema } from "effect";

const EditableText = Schema.Struct({
	...CanvasTextElement.fields,
	/** The words before wrapping, when wrapping added line breaks to `text`. */
	sourceText: Schema.optionalKey(Schema.String),
});
export interface EditableText extends Schema.Schema.Type<typeof EditableText> {}

export const EditableElement = Schema.Union([
	CanvasShapeElement,
	EditableText,
	CanvasConnectorElement,
	CanvasLineElement,
	CanvasFrameElement,
	CanvasIconElement,
]);
export type EditableElement = typeof EditableElement.Type;

/** A drawing scene that also remembers which line breaks came from wrapping. */
export const EditableCanvas = Schema.Struct({
	...CanvasSpec.fields,
	elements: Schema.Array(EditableElement).pipe(Schema.mutable),
});
export interface EditableCanvas extends Schema.Schema.Type<typeof EditableCanvas> {}

export const sourceTextOf = ({ sourceText, text }: EditableText): string => sourceText ?? text;

export function withWrappedText(
	element: EditableText,
	text: string,
	sourceText: string,
): EditableText {
	const { sourceText: _sourceText, ...label } = element;
	return { ...label, text, ...(text === sourceText ? {} : { sourceText }) };
}
