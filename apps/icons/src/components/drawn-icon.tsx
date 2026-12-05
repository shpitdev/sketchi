import { useAtomValue } from "@effect/atom-react";
import { type IconRecipe } from "@sketchi/drawing";

import { previewMode as previewModeAtom } from "../features/browser/preview-mode";
import { RecipePreview } from "./recipe-preview";

/**
 * A drawing as it lands in Excalidraw: alone, or with its name written under
 * it in the same hand, in the proportions the named libraries use.
 */
export function DrawnIcon({
	className,
	label,
	name,
	recipe,
}: {
	/** Sizes the drawing, or the drawing and its name together. */
	readonly className: string;
	/** Accessible name; omitted, the drawing is decorative. */
	readonly label?: string;
	/** The name to write under the drawing; omitted, the drawing stands alone. */
	readonly name?: string | undefined;
	readonly recipe: IconRecipe;
}) {
	const previewMode = useAtomValue(previewModeAtom);
	if (name === undefined) {
		return <RecipePreview className={className} {...(label ? { label } : {})} recipe={recipe} />;
	}
	return (
		<span
			aria-label={label}
			className={`drawn-icon ${className}`}
			data-preview={previewMode}
			role={label ? "img" : undefined}
		>
			<RecipePreview className="drawn-icon__drawing" recipe={recipe} />
			<span aria-hidden="true" className="drawn-icon__name">
				{name}
			</span>
		</span>
	);
}
