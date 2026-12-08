import { useAtomValue } from "@effect/atom-react";
import { type IconRecipe } from "@sketchi/drawing";

import { previewMode as previewModeAtom } from "../features/browser/preview-mode";
import { RecipePreview } from "./recipe-preview";

export function DrawnIcon({
	className,
	accessibleName,
	name,
	recipe,
}: {
	readonly className: string;
	readonly accessibleName?: string;
	readonly name?: string | undefined;
	readonly recipe: IconRecipe;
}) {
	const previewMode = useAtomValue(previewModeAtom);
	if (name === undefined) {
		return (
			<RecipePreview
				className={className}
				{...(accessibleName ? { accessibleName } : {})}
				recipe={recipe}
			/>
		);
	}
	return (
		<span
			aria-label={accessibleName}
			className={`drawn-icon ${className}`}
			data-preview={previewMode}
			role={accessibleName ? "img" : undefined}
		>
			<RecipePreview className="drawn-icon__drawing" recipe={recipe} />
			<span aria-hidden="true" className="drawn-icon__name">
				{name}
			</span>
		</span>
	);
}
