import { IconRecipeSchema } from "@sketchi/drawing";
import { IconManifest } from "@sketchi/icon-catalog";
import { Duration, Effect, Schema } from "effect";
import { Query } from "effect/ui";

import { IconQueryError, loadPublished, retryOnce } from "../browser/query";
import { DRAWINGS_PATH, PublishedDrawings } from "./drawings";

/**
 * A manifest whose `icons` can stop at the first screenful: the server sends that much with the
 * page, and the browser asks for the whole catalog once a search, filter or scroll needs it.
 */
export class CatalogIcons extends Query.Service<CatalogIcons>()("icons/CatalogIcons", {
	args: { isWhole: Schema.Boolean },
	success: IconManifest,
	error: IconQueryError,
	staleTime: Duration.infinity,
	idleTimeToLive: Duration.infinity,
}) {
	static readonly browserLayer = this.toLayer(() =>
		loadPublished("/icons-manifest.json", "Icon library", IconManifest),
	);
}

export class CatalogDrawings extends Query.Service<CatalogDrawings>()("icons/CatalogDrawings", {
	success: Schema.Record(Schema.String, IconRecipeSchema),
	error: IconQueryError,
	staleTime: Duration.infinity,
	idleTimeToLive: Duration.infinity,
	server: false,
}) {
	static readonly layer = this.toLayer(() =>
		loadPublished(DRAWINGS_PATH, "Drawings", PublishedDrawings).pipe(Effect.retry(retryOnce)),
	);
}
