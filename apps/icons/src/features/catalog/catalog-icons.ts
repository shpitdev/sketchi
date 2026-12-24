import { IconRecipeSchema } from "@sketchi/drawing";
import { IconManifest } from "@sketchi/icon-catalog";
import { Duration, Effect, Layer, Schema } from "effect";
import { Query } from "effect/ui";

import { IconQueryError, loadPublished, retryOnce } from "../browser/query";
import { DRAWINGS_PATH, PublishedDrawings } from "./drawings";

/** The whole catalog. The browser asks for it once a search, a filter or a scroll needs it. */
export class CatalogIcons extends Query.Service<CatalogIcons>()("icons/CatalogIcons", {
	success: IconManifest,
	error: IconQueryError,
	staleTime: Duration.infinity,
	idleTimeToLive: Duration.infinity,
	server: false,
}) {
	static readonly layer = this.toLayer(() =>
		loadPublished("/icons-manifest.json", "Icon library", IconManifest),
	);
}

/**
 * What the catalog opens with. The server sends the first screenful, with the whole catalog's counts;
 * a browser that opens the catalog from another page has the whole catalog to show.
 */
export class FirstCatalogIcons extends Query.Service<FirstCatalogIcons>()(
	"icons/FirstCatalogIcons",
	{
		success: IconManifest,
		error: IconQueryError,
		staleTime: Duration.infinity,
		idleTimeToLive: Duration.infinity,
	},
) {
	static readonly browserLayer = this.toLayer(() => CatalogIcons.get({})).pipe(
		Layer.provide(CatalogIcons.layer),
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
