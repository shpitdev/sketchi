import { Record as Rec, Schema, SchemaGetter } from "effect";
import { type IconRecipe, IconRecipeSchema } from "@sketchi/drawing";

export const DRAWINGS_PATH = "/icon-drawings.json";
export const DRAWINGS_LIBRARY_PATH = "/sketchi-icons.excalidrawlib";
export const DRAWINGS_NAMED_LIBRARY_PATH = "/sketchi-icons-with-names.excalidrawlib";

export type IconDrawings = Readonly<Record<string, IconRecipe>>;

/** The recipes drawn for catalog marks, in manifest order; concept recipes are not marks. */
export function catalogDrawings(
	slugs: readonly string[],
	recipes: Readonly<Record<string, unknown>>,
): IconDrawings {
	const drawings: Record<string, IconRecipe> = {};
	for (const slug of slugs) {
		const recipe = recipes[slug];
		if (recipe !== undefined) drawings[slug] = recipe as IconRecipe;
	}
	return drawings;
}

/** The published drawings file; an entry that is not a recipe is dropped, not fatal. */
export const PublishedDrawings = Schema.Record(Schema.String, Schema.Unknown).pipe(
	Schema.decodeTo(Schema.Record(Schema.String, IconRecipeSchema), {
		decode: SchemaGetter.transform(Rec.filter(Schema.is(IconRecipeSchema))),
		encode: SchemaGetter.transform((drawings) => drawings),
	}),
);
