import { Schema } from "effect";
import generatedCatalogJson from "./generated/icon-catalog.json" with { type: "json" };
import { IconCatalog, type SketchiIcon } from "./manifest";
import { canonicalIconSlug } from "./folded-slugs";
import { isNodeLogoEligible, isStandaloneWordmark } from "./node-logos";

// @effect-diagnostics-next-line schemaSync:off -- Every consumer reads the generated catalog as a module constant, so it is decoded once at load.
const catalog = Schema.decodeUnknownSync(IconCatalog)(generatedCatalogJson);
const iconBySlug = new Map(catalog.manifest.icons.map((icon) => [icon.slug, icon]));

/** Public URL prefix of catalog SVG sources, relative to the package `svg/` directory. */
export const ICON_SOURCE_URL_PREFIX = "/output/upload-ready/svg/";

export const iconManifest = catalog.manifest;

/** Catalog marks that diagrams may embed inside nodes, in manifest order. */
export const nodeLogoIcons: readonly SketchiIcon[] =
	catalog.manifest.icons.filter(isNodeLogoEligible);

/** Wordmarks that diagrams may place as standalone icons, in manifest order. */
export const standaloneWordmarkIcons: readonly SketchiIcon[] =
	catalog.manifest.icons.filter(isStandaloneWordmark);

/** The mark a slug names, following a folded slug to the mark it ships under. */
export function getIconBySlug(slug: string): SketchiIcon | undefined {
	return iconBySlug.get(canonicalIconSlug(slug));
}

export function getIconSourcePath(slug: string): string | undefined {
	const shipped = canonicalIconSlug(slug);
	return Object.hasOwn(catalog.sources, shipped) ? catalog.sources[shipped] : undefined;
}

/** Source file of an icon relative to this package's `svg/` directory. */
export function getIconSourceFile(slug: string): string | undefined {
	const sourcePath = getIconSourcePath(slug);
	return sourcePath?.startsWith(ICON_SOURCE_URL_PREFIX)
		? sourcePath.slice(ICON_SOURCE_URL_PREFIX.length)
		: undefined;
}
