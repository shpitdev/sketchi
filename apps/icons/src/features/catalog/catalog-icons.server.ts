import { iconManifest } from "@sketchi/icon-catalog/catalog";
import { Effect } from "effect";

import { FirstCatalogIcons } from "./catalog-icons";
import { PAGE_SIZE } from "./catalog-model";
import { filterIcons } from "./filter";

const firstScreenful = {
	...iconManifest,
	icons: filterIcons(iconManifest.icons, { collections: new Set(), query: "" }).slice(0, PAGE_SIZE),
};

export const catalogIconsServerLayer = FirstCatalogIcons.toLayer(() =>
	Effect.succeed(firstScreenful),
);
