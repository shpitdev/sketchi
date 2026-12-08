import { fnv1a32 } from "./hash";
import { type IconRecipe } from "./icon-recipe";
import { Schema } from "effect";

export const COMMUNITY_ICON_SLUG_PREFIX = "community/";

export const COMMUNITY_ICON_COLLECTION = "community";

/** Its own namespace, so no recipe an agent hands a diagram can stand in for a catalog or community mark. */
export const DRAWN_ICON_SLUG_PREFIX = "drawn/";

export const DRAWN_ICON_COLLECTION = "drawn";

export const DIAGRAM_ICON_SLUG_PATTERN =
	/^(?:community\/|drawn\/)?(?=[a-z0-9-]{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/u;
export const DIAGRAM_ICON_SLUG_MAX_LENGTH = 64 + COMMUNITY_ICON_SLUG_PREFIX.length;

export const DiagramIconRef = Schema.Struct({
	slug: Schema.NonEmptyString.check(
		Schema.isPattern(DIAGRAM_ICON_SLUG_PATTERN),
		Schema.isMaxLength(DIAGRAM_ICON_SLUG_MAX_LENGTH),
	),
}).annotate({ identifier: "DiagramIconRef" });

export interface DiagramIconRef extends Schema.Schema.Type<typeof DiagramIconRef> {}

export function isDiagramIconSlug(value: string): boolean {
	return value.length <= DIAGRAM_ICON_SLUG_MAX_LENGTH && DIAGRAM_ICON_SLUG_PATTERN.test(value);
}

export function isCommunityIconSlug(value: string): boolean {
	return value.startsWith(COMMUNITY_ICON_SLUG_PREFIX) && isDiagramIconSlug(value);
}

export function isDrawnIconSlug(value: string): boolean {
	return value.startsWith(DRAWN_ICON_SLUG_PREFIX) && isDiagramIconSlug(value);
}

function canonicalJson(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
	if (value !== null && typeof value === "object") {
		return `{${Object.keys(value)
			.sort()
			.map(
				(key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`,
			)
			.join(",")}}`;
	}
	return JSON.stringify(value) ?? "null";
}

export function drawnIconSlug(recipe: IconRecipe): string {
	const text = canonicalJson(recipe);
	// Two passes in opposite directions make a 64-bit content key.
	const reversed = text.split("").reverse().join("");
	return `${DRAWN_ICON_SLUG_PREFIX}${fnv1a32(text, "hex", "utf16")}${fnv1a32(reversed, "hex", "utf16")}`;
}
