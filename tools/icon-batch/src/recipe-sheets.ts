import { type IconRecipe, IconRecipeSchema } from "@sketchi/drawing";
import { LARGE_ICON_SIZE, NODE_ICON_SIZE, previewScene } from "@sketchi/icon-draw";
import { Effect, FileSystem, Path, Schema } from "effect";

import { exportScenePng } from "./excalidraw-export";
import { SHEET_PAPER, type SheetCell, writeContactSheets } from "./sheets";

export type SheetTheme = keyof typeof SHEET_PAPER;

export interface RecipeSheetMark {
	readonly slug: string;
	readonly name: string;
	readonly svg: string | undefined;
	readonly recipe: IconRecipe;
}

const recipeCell = Effect.fnUntraced(function* (mark: RecipeSheetMark, theme: SheetTheme) {
	// Excalidraw's dark theme inverts a light scene, so the export starts on white either way.
	const exportOptions = { backgroundColor: SHEET_PAPER.light.paper, darkMode: theme === "dark" };
	const large = yield* Effect.promise(() =>
		exportScenePng(previewScene(mark.recipe, LARGE_ICON_SIZE), {
			...exportOptions,
			padding: 8,
			scale: 2,
		}),
	);
	const small = yield* Effect.promise(() =>
		exportScenePng(previewScene(mark.recipe, NODE_ICON_SIZE), {
			...exportOptions,
			padding: 4,
			scale: 2,
		}),
	);
	return {
		slug: mark.slug,
		caption: `${mark.name} | ${mark.recipe.parts.length} parts`,
		captionColor: SHEET_PAPER[theme].muted,
		sourceSvg: mark.svg,
		large,
		small,
	} satisfies SheetCell;
});

/**
 * Contact sheets of committed recipes: each mark's source beside its recipe at
 * four times node size and at node size, on light paper or Excalidraw's dark
 * theme.
 */
export const writeRecipeSheets = Effect.fn("sketchi.iconBatch.writeRecipeSheets")(function* (
	marks: readonly RecipeSheetMark[],
	theme: SheetTheme,
	outDir: string,
	label: string,
) {
	const path = yield* Path.Path;
	const cells = yield* Effect.forEach(marks, (mark) => recipeCell(mark, theme));
	return yield* writeContactSheets(cells, {
		paper: SHEET_PAPER[theme],
		fileName: (page) => path.join(outDir, `${label}-${theme}-${page}.png`),
	});
});

const decodeRecipe = Schema.decodeUnknownEffect(Schema.fromJsonString(IconRecipeSchema));

export const readRecipe = Effect.fn("sketchi.iconBatch.readRecipe")(function* (
	recipesDir: string,
	slug: string,
) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	return yield* decodeRecipe(yield* fs.readFileString(path.join(recipesDir, `${slug}.json`)));
});
