import { useAtomValue } from "@effect/atom-react";
import { type IconRecipe } from "@sketchi/drawing";

import { previewMode as previewModeAtom } from "../features/browser/preview-mode";
import { RecipePreview } from "./recipe-preview";

export function DrawnIcon({
	className,
	label,
	name,
	recipe,
}: {
	readonly className: string;
	readonly label?: string;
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
