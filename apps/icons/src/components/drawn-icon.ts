import type { IconRecipe } from "@sketchi/drawing";
import { Function } from "effect";
import type { Html } from "effect/ui/html";

import type { PreviewMode } from "../features/browser/drawing-display";
import { RECIPE_PREVIEW_SIZE, recipePreview } from "../shared/recipe-drawing";

/** Excalidraw inverts the entire light canvas, including brand colors, in dark mode. */
const PALETTE = { ink: "#1e1e1e", paper: "#ffffff" } as const;
const DARK_FILTER = "invert(93%) hue-rotate(180deg)";
const PADDING = 4;
const VIEW_BOX = `${-PADDING} ${-PADDING} ${RECIPE_PREVIEW_SIZE + PADDING * 2} ${RECIPE_PREVIEW_SIZE + PADDING * 2}`;

const drawRecipe = Function.memoize((recipe: IconRecipe) => recipePreview(recipe, PALETTE));

interface Drawing {
	readonly accessibleName?: string;
	readonly className: string;
	readonly preview: PreviewMode;
	readonly recipe: IconRecipe;
}

export const RecipePreview = <M>(
	h: Html.H<M>,
	{ accessibleName, className, preview, recipe }: Drawing,
) =>
	h.svg
		.class(className)
		.attrs({
			"aria-hidden": accessibleName ? undefined : "true",
			"aria-label": accessibleName,
			"data-recipe-preview": preview,
			filter: preview === "dark" ? DARK_FILTER : undefined,
			role: accessibleName ? "img" : undefined,
			viewBox: VIEW_BOX,
		})
		.children(
			drawRecipe(recipe).parts.map((part) =>
				part.kind === "text"
					? h.svgText
							.attrs({
								"dominant-baseline": "central",
								fill: part.fill,
								"font-family": "var(--font-script)",
								"font-size": `${part.size}`,
								"text-anchor": "middle",
								x: `${part.x}`,
								y: `${part.y}`,
							})
							.children(part.text)
					: h.g(
							...part.paths.map((path) =>
								h.path.attrs({
									d: path.d,
									fill: path.fill,
									stroke: path.stroke,
									"stroke-linecap": "round",
									"stroke-linejoin": "round",
									"stroke-width": `${path.strokeWidth}`,
								}),
							),
						),
			),
		);

/** The drawing alone, or with its name written under it in the drawing's own hand. */
export const DrawnIcon = <M>(
	h: Html.H<M>,
	{ name, ...drawing }: Drawing & { readonly name: string | null },
) =>
	name === null
		? RecipePreview(h, drawing)
		: h.span
				.class(`drawn-icon ${drawing.className}`)
				.attrs({
					"aria-label": drawing.accessibleName,
					"data-preview": drawing.preview,
					role: drawing.accessibleName ? "img" : undefined,
				})
				.children(
					RecipePreview(h, {
						className: "drawn-icon__drawing",
						preview: drawing.preview,
						recipe: drawing.recipe,
					}),
					h.span.class("drawn-icon__name").attr("aria-hidden", "true").children(name),
				);
